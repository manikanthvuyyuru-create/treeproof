import { Router } from "express";
import multer from "multer";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { ok, fail } from "../utils/response.js";
import cloudinary, { cloudinaryConfigured } from "../config/cloudinary.js";
import { query } from "../config/db.js";
import { canAccessProject, getProjectIdForTree } from "../middleware/access.js";

const router = Router();

// Validate actual file magic bytes for JPEG / PNG / WebP
function detectImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return { mime: "image/jpeg", format: "jpg" };
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return { mime: "image/png", format: "png" };
  if (buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP") return { mime: "image/webp", format: "webp" };
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

router.post("/images", requireAuth, (req, res, next) => {
  upload.single("image")(req, res, (err) => {
    if (err) {
      if (err.code === "LIMIT_FILE_SIZE") return fail(res, "Image exceeds 5MB size limit", 400);
      return fail(res, err.message || "Upload failed", 400);
    }
    next();
  });
}, asyncHandler(async (req, res) => {
  // Validate file presence and real image content BEFORE external-storage configuration check
  if (!req.file) return fail(res, "No image file provided (field name: image)", 400);
  const detected = detectImageType(req.file.buffer);
  if (!detected) return fail(res, "Unsupported or invalid image content. Only JPEG, PNG and WebP images are allowed.", 400);

  const { tree_id, inspection_id, latitude, longitude, purpose } = req.body || {};
  let projectId = null;
  let subFolder = "";

  if (purpose === "profile") {
    subFolder = "profiles";
  } else if (purpose === "project") {
    subFolder = "projects";
  } else {
    if (!tree_id) return fail(res, "tree_id is required for tree photographs", 400);
    projectId = await getProjectIdForTree(tree_id);
    if (!projectId) return fail(res, "Tree not found", 404);
    const access = await canAccessProject(req.user, projectId);
    const tr = await query("SELECT caretaker_id FROM trees WHERE tree_id=$1", [tree_id]);
    const isCaretaker = tr.rows[0]?.caretaker_id === req.user.user_id;
    if (!(access.role || isCaretaker || req.user.role === "INSPECTOR")) return fail(res, "Forbidden", 403);
  }

  if (!cloudinaryConfigured) {
    return fail(res, "Image storage (Cloudinary) is not configured on this server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET environment variables.", 503);
  }

  const baseFolder = process.env.CLOUDINARY_FOLDER || "treeproof";
  const folder = subFolder ? `${baseFolder}/${subFolder}` : baseFolder;
  const uploadResult = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: "image", format: detected.format, overwrite: false },
      (error, result) => {
        if (error) { error.status = 502; error.message = `Cloudinary storage upload failed: ${error.message || "provider error"}`; return reject(error); }
        resolve(result);
      }
    );
    stream.on("error", (err) => { err.status = 502; reject(err); });
    stream.end(req.file.buffer);
  });

  if (purpose === "profile") {
    await query("UPDATE users SET profile_image=$1, updated_at=NOW() WHERE user_id=$2", [uploadResult.secure_url, req.user.user_id]);
    return ok(res, { profile_image: uploadResult.secure_url, public_id: uploadResult.public_id }, "Profile image uploaded", 201);
  }
  if (purpose === "project") {
    return ok(res, { image_url: uploadResult.secure_url, public_id: uploadResult.public_id }, "Project image uploaded", 201);
  }

  const p = await query(
    `INSERT INTO tree_photos (tree_id, inspection_id, uploaded_by, photo_url, public_id, latitude, longitude)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [tree_id, inspection_id || null, req.user.user_id, uploadResult.secure_url, uploadResult.public_id, latitude || null, longitude || null]
  );
  return ok(res, { photo: p.rows[0] }, "Image uploaded", 201);
}));

router.delete("/:id", requireAuth, asyncHandler(async (req, res) => {
  const r = await query("SELECT * FROM tree_photos WHERE photo_id=$1", [req.params.id]);
  if (r.rowCount === 0) return fail(res, "Photo not found", 404);
  const photo = r.rows[0];
  const projectId = await getProjectIdForTree(photo.tree_id);
  const access = await canAccessProject(req.user, projectId);
  if (!(req.user.role === "ADMIN" || photo.uploaded_by === req.user.user_id || access.role === "ORGANIZER")) {
    return fail(res, "Forbidden", 403);
  }
  if (cloudinaryConfigured && photo.public_id) {
    await cloudinary.uploader.destroy(photo.public_id);
  }
  await query("DELETE FROM tree_photos WHERE photo_id=$1", [req.params.id]);
  return ok(res, null, "Photo deleted");
}));

export default router;

import { z } from "zod";
import { fail } from "../utils/response.js";

export function validate(schema, source = "body") {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      return fail(res, "Validation failed", 400, result.error.errors.map(e => ({ path: e.path.join('.'), message: e.message })));
    }
    req[source] = result.data;
    next();
  };
}

export const registerSchema = z.object({
  full_name: z.string().min(2).max(120),
  email: z.string().email().max(160),
  phone: z.string().max(40).optional().nullable(),
  password: z.string().min(8).max(128).regex(/[A-Z]/, "Must include an uppercase letter").regex(/[a-z]/, "Must include a lowercase letter").regex(/[0-9]/, "Must include a number"),
  confirm_password: z.string(),
  account_type: z.enum(["INDIVIDUAL","ORGANIZER","CARETAKER","INSPECTOR"]).optional(),
  terms: z.boolean().optional(),
  verification_code: z.string().optional()
}).refine(d => d.password === d.confirm_password, { message: "Passwords do not match", path: ["confirm_password"] });

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

export const verifyLoginSchema = z.object({
  challenge: z.string().min(10),
  code: z.string().trim()
});

export const loginChallengeSchema = z.object({
  challenge: z.string().min(10)
});

export const projectSchema = z.object({
  project_name: z.string().min(2).max(160),
  description: z.string().max(5000).optional().nullable(),
  start_date: z.string().optional().nullable(),
  end_date: z.string().optional().nullable(),
  target_tree_count: z.coerce.number().int().min(0).optional().nullable(),
  location: z.string().max(300).optional().nullable(),
  visibility: z.enum(["PUBLIC","PRIVATE"]).optional(),
  status: z.enum(["PLANNED","ACTIVE","COMPLETED","ARCHIVED"]).optional(),
  image_url: z.string().url().optional().nullable().or(z.literal(""))
});

export const siteSchema = z.object({
  site_name: z.string().min(2).max(160),
  address: z.string().max(500).optional().nullable(),
  latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
  longitude: z.coerce.number().min(-180).max(180).optional().nullable()
});

export const treeSchema = z.object({
  site_id: z.string().uuid(),
  species_name: z.string().max(120).optional().nullable(),
  common_name: z.string().max(120).optional().nullable(),
  planted_date: z.string().min(1),
  caretaker_id: z.string().uuid().optional().nullable().or(z.literal("")),
  current_status: z.enum(["ALIVE","DEAD","MISSING","NEEDS_ATTENTION","NEEDS_INSPECTION","UNDER_REVIEW"]).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
  longitude: z.coerce.number().min(-180).max(180).optional().nullable(),
  remarks: z.string().max(2000).optional().nullable()
});

export const inspectionSchema = z.object({
  tree_id: z.string().uuid(),
  inspection_date: z.string().optional().nullable(),
  condition: z.enum(["ALIVE","DEAD","MISSING","NEEDS_ATTENTION","NEEDS_INSPECTION","UNDER_REVIEW"]),
  height_cm: z.coerce.number().min(0).optional().nullable(),
  trunk_girth_cm: z.coerce.number().min(0).optional().nullable(),
  leaf_condition: z.string().max(60).optional().nullable(),
  soil_condition: z.string().max(60).optional().nullable(),
  watering_condition: z.string().max(60).optional().nullable(),
  remarks: z.string().max(2000).optional().nullable(),
  latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
  longitude: z.coerce.number().min(-180).max(180).optional().nullable(),
  idempotency_key: z.string().max(80).optional().nullable()
});

export const taskSchema = z.object({
  tree_id: z.string().uuid().optional().nullable(),
  project_id: z.string().uuid().optional().nullable(),
  assigned_to: z.string().uuid().optional().nullable(),
  task_type: z.enum(["WATERING","WEEDING","SOIL_MAINTENANCE","MULCHING","TREE_PROTECTION","TREE_INSPECTION","OTHER"]).optional(),
  description: z.string().max(2000).optional().nullable(),
  due_date: z.string().optional().nullable(),
  idempotency_key: z.string().max(80).optional().nullable()
});

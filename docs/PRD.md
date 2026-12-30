# TREEPROOF
## Complete Product Requirements Document (PRD) and Master Development Prompt

**Project Name:** TreeProof  
**Full Name:** Tree Plantation & Survival Monitoring System  
**Tagline:** Track Your Trees. Prove Their Growth.  
**Project Category:** Environmental Technology / Sustainability  
**Application Type:** Full-Stack Web Application / Responsive PWA  
**Development Level:** Complete working software product  
**Target Users:** Individuals, students, schools, colleges, NGOs, companies, environmental organizations, caretakers and administrators.

---

# PART 1: PROJECT OVERVIEW

## 1.1 Project Description

TreeProof is a full-stack tree plantation registration, monitoring and survival management platform.

The system allows individuals and organizations to register trees, create plantation campaigns, monitor tree health, record inspections, manage maintenance activities, track replacement trees and calculate plantation survival rates.

The main purpose is to monitor what happens to trees after plantation rather than simply recording the number of saplings planted.

Every registered tree must have a unique identification number and an individual digital history.

## 1.2 Main Objectives

1. Digitally register planted trees.
2. Generate unique Tree IDs.
3. Manage individual and organizational plantation projects.
4. Store tree species, location and plantation information.
5. Monitor tree conditions through inspections.
6. Upload and maintain photographic evidence.
7. Track tree growth measurements.
8. Assign caretakers.
9. Schedule watering and maintenance activities.
10. Record dead, missing and living trees.
11. Track replacement trees separately.
12. Calculate original tree survival rates.
13. Display plantation analytics.
14. Generate PDF and CSV reports.
15. Provide a responsive mobile-friendly experience.
16. Support secure multi-user access.

## 1.3 Product Vision

Build an accessible digital platform that helps people and organizations take responsibility for trees throughout their lifecycle.

## 1.4 Product Mission

Transform plantation activities into traceable, measurable and maintainable environmental projects.

---

# PART 2: USER TYPES AND ROLES

Implement role-based access control.

## 2.1 Individual User

Permissions:

- Register and manage personal trees.
- Create personal plantation projects.
- View tree history.
- Upload inspection photographs.
- Record tree conditions.
- Manage personal maintenance tasks.
- View personal analytics.

## 2.2 Organizer

Permissions:

- Create plantation campaigns.
- Manage plantation projects.
- Create plantation sites.
- Add project members.
- Register trees under projects.
- Assign caretakers.
- View project reports.
- Monitor project progress.

## 2.3 Caretaker

Permissions:

- View assigned trees.
- View maintenance tasks.
- Update task status.
- Submit tree observations.
- Upload maintenance photographs.
- Report tree problems.

## 2.4 Inspector

Permissions:

- View assigned inspection records.
- Conduct tree inspections.
- Record measurements.
- Upload evidence.
- Review submitted records when authorized.
- Flag inaccurate or incomplete information.

## 2.5 Administrator

Permissions:

- Manage user accounts.
- Manage platform roles.
- View all authorized projects.
- Manage tree species.
- Monitor application activity.
- Review reports and flagged records.
- Manage system configuration.

## 2.6 Public Visitor

Permissions:

- View publicly published projects.
- View publicly visible plantation statistics.
- Explore permitted plantation locations.
- View public tree information.

Public visitors must not access private user information or restricted project records.

---

# PART 3: COMPLETE FRONTEND REQUIREMENTS

## 3.1 Design Requirements

Create a professional, modern, responsive environmental technology interface.

Design direction:

- Nature-inspired green colour palette.
- White and light neutral backgrounds.
- Dark green navigation elements.
- Modern cards.
- Rounded corners.
- Subtle shadows.
- Clean typography.
- Professional dashboard.
- Consistent spacing.
- Accessible contrast.
- Responsive layouts.

Suggested colours:

- Primary: #176B3A
- Secondary: #2E8B57
- Accent: #A3D977
- Background: #F5F8F4
- Text: #1F2937
- White: #FFFFFF
- Warning: #E9A23B
- Danger: #DC4545

Do not make the interface childish or overly decorative.

The interface must look like a genuine environmental management software product.

## 3.2 Responsive Layout

Support:

- Desktop computers.
- Laptops.
- Tablets.
- Android smartphones.
- iPhones.

Desktop:

- Sidebar navigation.
- Top navigation bar.
- Main dashboard area.
- Responsive content cards.

Mobile:

- Collapsible navigation.
- Mobile-friendly forms.
- Responsive tables or card lists.
- Touch-friendly controls.
- Properly scaled charts.
- No horizontal overflow.

## 3.3 Required Frontend Pages

### A. Landing Page — index.html

Include:

- TreeProof logo.
- Navigation bar.
- Home.
- About.
- Features.
- How It Works.
- Public Projects.
- Contact.
- Login button.
- Register button.

Hero section:

Heading:
"Plant Trees. Track Growth. Make Every Tree Count."

Description:
"Register, monitor and maintain planted trees with a transparent digital plantation monitoring platform."

Buttons:

- Get Started.
- Explore Projects.

Additional sections:

- Platform introduction.
- Main features.
- How TreeProof works.
- Environmental monitoring benefits.
- Statistics from real platform data.
- Featured public projects.
- Frequently asked questions.
- Footer.

Do not display fabricated platform statistics as real data. Use clearly labelled sample data when appropriate.

### B. Registration Page — register.html

Fields:

- Full name.
- Email.
- Phone number.
- Password.
- Confirm password.
- Account type.
- Terms acceptance.

Requirements:

- Client-side validation.
- Server-side validation.
- Duplicate email checking.
- Password strength checking.
- Password confirmation.
- Clear error messages.
- Successful registration feedback.

Do not allow users to self-register as administrators.

### C. Login Page — login.html

Fields:

- Email.
- Password.
- Remember me, if supported securely.
- Forgot password.
- Login button.

Requirements:

- Authentication.
- Invalid credential messages.
- Secure session/token handling.
- Redirect based on permissions.

### D. Dashboard — dashboard.html

Display:

Statistics cards:

- Total original trees planted.
- Living original trees.
- Dead original trees.
- Missing or unknown trees.
- Replacement trees.
- Survival percentage.
- Pending inspections.
- Overdue maintenance tasks.

Charts:

- Survival statistics.
- Tree species distribution.
- Monthly plantation activity.
- Inspection activity.
- Growth trends.

Additional sections:

- Recent projects.
- Recently registered trees.
- Recent inspections.
- Pending tasks.
- Recent notifications.

Dashboard content must depend on the logged-in user's permissions.

### E. Projects Page — projects.html

Features:

- Display projects.
- Search projects.
- Filter by status.
- Filter by date.
- Sort projects.
- View project details.
- Create new project.
- Edit authorized projects.
- Archive projects.

Project fields:

- Project name.
- Description.
- Organizer.
- Start date.
- End date.
- Main location.
- Target tree count.
- Visibility.
- Status.

### F. Create Project — create-project.html

Provide a form for:

- Project name.
- Description.
- Start date.
- End date.
- Plantation target.
- Location.
- Project visibility.
- Project image.

Validate all required fields.

### G. Trees Page — trees.html

Display registered trees in a table or responsive cards.

Columns:

- Tree ID.
- Tree name.
- Species.
- Plantation date.
- Location.
- Current status.
- Caretaker.
- Last inspection.
- Actions.

Features:

- Search by Tree ID.
- Search by species.
- Filter by project.
- Filter by site.
- Filter by status.
- Sort by plantation date.
- View details.
- Edit authorized records.

### H. Add Tree — add-tree.html

Fields:

- Tree name or common name.
- Species.
- Plantation date.
- Project.
- Plantation site.
- Latitude.
- Longitude.
- Planted by.
- Caretaker.
- Initial photograph.
- Remarks.

Generate a unique Tree ID on the server.

Suggested format:

TP-YYYY-000001

The ID must be unique even when multiple users register trees simultaneously.

### I. Tree Details — tree-details.html

Display:

- Tree ID.
- Tree name.
- Species.
- Plantation date.
- Plantation project.
- Plantation site.
- GPS coordinates.
- Initial photo.
- Current status.
- Caretaker.
- Latest inspection.
- Growth measurements.
- Replacement information.

Include tabs or sections:

1. Overview.
2. Inspection History.
3. Photographs.
4. Growth History.
5. Maintenance History.
6. Replacement Information.

Include a chronological tree lifecycle timeline.

### J. Inspection Page — inspections.html

Features:

- List inspections.
- Search inspections.
- Filter by tree.
- Filter by inspector.
- Filter by date.
- Filter by review status.
- Create inspection.
- View inspection details.

Inspection fields:

- Tree ID.
- Inspector.
- Inspection date.
- Tree condition.
- Height in centimetres.
- Trunk measurement where appropriate.
- Leaf condition.
- Soil condition.
- Watering condition.
- Remarks.
- Photographs.
- GPS coordinates when available.

### K. Maintenance Page — tasks.html

Features:

- List maintenance tasks.
- Create tasks.
- Assign caretakers.
- Set due dates.
- Track progress.
- Complete tasks.
- Cancel tasks.
- Show overdue tasks.

Task types:

- Watering.
- Weeding.
- Soil maintenance.
- Mulching.
- Tree protection.
- Tree inspection.
- Other.

Task statuses:

- Pending.
- In Progress.
- Completed.
- Overdue.
- Cancelled.

### L. Map Page — map.html

Use Leaflet.js and OpenStreetMap.

Features:

- Display plantation locations.
- Display individual tree markers.
- Display project locations.
- Filter by project.
- Filter by status.
- Open tree information from markers.
- Centre map on selected project.
- Support browser geolocation with user permission.

Do not require a user's location without explaining why it is needed.

### M. Analytics Page — analytics.html

Display:

- Original plantation count.
- Living original trees.
- Dead original trees.
- Unknown or uninspected trees.
- Replacement tree count.
- Survival rate.
- Species distribution.
- Project comparison.
- Growth trends.
- Maintenance completion.

Use Chart.js.

### N. Reports Page — reports.html

Generate:

- Project reports.
- Plantation reports.
- Survival reports.
- Inspection reports.
- Maintenance reports.
- Species reports.
- Replacement reports.

Export formats:

- PDF.
- CSV.
- Printable HTML.

### O. Profile Page — profile.html

Include:

- Name.
- Email.
- Phone.
- Profile image.
- Role.
- Registration date.
- Edit profile.
- Change password.

### P. Settings Page — settings.html

Include:

- Account settings.
- Notification preferences.
- Privacy preferences.
- Language preferences.
- Theme preferences, if implemented.

---

# PART 4: BACKEND REQUIREMENTS

## 4.1 Backend Technology

Use:

- Node.js.
- Express.js.
- PostgreSQL.
- pg database driver.
- bcrypt for password hashing.
- JWT for authentication.
- Multer for file handling.
- Cloudinary for image storage.
- Zod or express-validator for validation.
- Helmet for security headers.
- CORS with explicit allowed origins.
- Rate limiting for sensitive endpoints.

Use a modular and maintainable backend architecture.

## 4.2 Backend Folder Structure

Create:

backend/

- src/
  - config/
  - controllers/
  - middleware/
  - models/
  - routes/
  - services/
  - validators/
  - utils/
  - jobs/
  - app.js
  - server.js
- database/
  - migrations/
  - seeds/
  - schema.sql
- tests/
- uploads/
- .env.example
- package.json
- README.md

Do not store production uploaded photographs permanently in a temporary local uploads directory. Use Cloudinary or another configured storage service.

## 4.3 Authentication Backend

Implement:

- User registration.
- User login.
- User logout.
- Current user endpoint.
- Refresh token handling if using refresh tokens.
- Password hashing.
- Password reset flow.
- Role-based authorization.

Security requirements:

- Never store plaintext passwords.
- Use bcrypt with an appropriate work factor.
- Validate credentials on the server.
- Protect private API routes.
- Avoid placing long-lived authentication tokens in localStorage.
- Prefer secure, HttpOnly, SameSite cookies for browser authentication where practical.
- Configure CSRF protection when cookie-based authentication requires it.
- Use short-lived access tokens.
- Never expose secret keys to frontend JavaScript.

## 4.4 Project Management Backend

Implement:

- Create project.
- Read projects.
- Update project.
- Archive project.
- Delete project only when safe and authorized.
- Add members.
- Remove members.
- Update member roles.
- View project details.
- View project statistics.

## 4.5 Tree Management Backend

Implement:

- Register tree.
- Generate Tree ID.
- Get tree details.
- List trees.
- Update tree information.
- Update tree status through a recorded event/inspection.
- Search trees.
- Filter trees.
- Link replacement tree.
- View tree history.

Tree ID generation must be collision-safe and database-enforced.

## 4.6 Inspection Backend

Implement:

- Create inspection.
- Retrieve inspections.
- Update authorized inspection information.
- Submit inspection for review.
- Approve inspection.
- Reject or flag inspection.
- Retrieve inspection history.
- Save measurements.
- Connect photographs to inspections.

Do not erase historical inspection records when newer inspections are created.

## 4.7 Maintenance Backend

Implement:

- Create task.
- Assign caretaker.
- Update task.
- Mark task complete.
- Cancel task.
- Retrieve assigned tasks.
- Find overdue tasks.
- Store task completion information.

## 4.8 Analytics Backend

Implement database-driven analytics.

Do not calculate critical survival statistics solely from arbitrary frontend values.

The backend must provide:

- Original trees planted.
- Living original trees.
- Dead original trees.
- Missing trees.
- Unknown/uninspected trees.
- Replacement trees.
- Survival rate.
- Project-wise statistics.
- Species-wise statistics.
- Inspection statistics.
- Maintenance completion rate.

## 4.9 File Upload Backend

Implement:

- Image upload.
- File type validation.
- File size restrictions.
- Secure upload.
- Cloudinary integration.
- Delete authorized media.
- Associate photographs with trees and inspections.

Never trust the filename or MIME type supplied by the browser alone. Validate actual file content where practical.

---

# PART 5: DATABASE DESIGN

Use PostgreSQL.

Create migrations and constraints for the following tables.

## 5.1 USERS

Columns:

- user_id: UUID primary key.
- full_name: VARCHAR.
- email: VARCHAR UNIQUE NOT NULL.
- phone: VARCHAR.
- password_hash: VARCHAR NOT NULL.
- role: VARCHAR.
- profile_image: TEXT.
- is_active: BOOLEAN.
- created_at: TIMESTAMP.
- updated_at: TIMESTAMP.

## 5.2 PROJECTS

Columns:

- project_id: UUID primary key.
- project_name: VARCHAR NOT NULL.
- description: TEXT.
- organizer_id: UUID foreign key to USERS.
- start_date: DATE.
- end_date: DATE.
- target_tree_count: INTEGER.
- location: TEXT.
- visibility: VARCHAR.
- status: VARCHAR.
- created_at: TIMESTAMP.
- updated_at: TIMESTAMP.

## 5.3 SITES

Columns:

- site_id: UUID primary key.
- project_id: UUID foreign key.
- site_name: VARCHAR.
- address: TEXT.
- latitude: DECIMAL.
- longitude: DECIMAL.
- created_at: TIMESTAMP.

## 5.4 PROJECT_MEMBERS

Columns:

- membership_id: UUID primary key.
- project_id: UUID foreign key.
- user_id: UUID foreign key.
- role: VARCHAR.
- joined_at: TIMESTAMP.

Add a unique constraint on project_id and user_id.

## 5.5 TREES

Columns:

- tree_id: UUID primary key.
- tree_code: VARCHAR UNIQUE NOT NULL.
- site_id: UUID foreign key.
- species_name: VARCHAR.
- common_name: VARCHAR.
- planted_date: DATE.
- planted_by: UUID foreign key.
- caretaker_id: UUID foreign key, nullable.
- current_status: VARCHAR.
- replacement_of: UUID self-referencing foreign key, nullable.
- created_at: TIMESTAMP.
- updated_at: TIMESTAMP.

A replacement tree must reference its original tree.

## 5.6 INSPECTIONS

Columns:

- inspection_id: UUID primary key.
- tree_id: UUID foreign key.
- inspector_id: UUID foreign key.
- inspection_date: TIMESTAMP.
- condition: VARCHAR.
- height_cm: DECIMAL.
- trunk_girth_cm: DECIMAL, nullable.
- leaf_condition: VARCHAR.
- soil_condition: VARCHAR.
- watering_condition: VARCHAR.
- remarks: TEXT.
- review_status: VARCHAR.
- reviewed_by: UUID foreign key, nullable.
- reviewed_at: TIMESTAMP, nullable.
- created_at: TIMESTAMP.

## 5.7 TREE_PHOTOS

Columns:

- photo_id: UUID primary key.
- tree_id: UUID foreign key.
- inspection_id: UUID foreign key, nullable.
- uploaded_by: UUID foreign key.
- photo_url: TEXT NOT NULL.
- public_id: TEXT.
- captured_at: TIMESTAMP, nullable.
- latitude: DECIMAL, nullable.
- longitude: DECIMAL, nullable.
- review_status: VARCHAR.
- created_at: TIMESTAMP.

## 5.8 CARE_TASKS

Columns:

- task_id: UUID primary key.
- tree_id: UUID foreign key.
- assigned_to: UUID foreign key.
- created_by: UUID foreign key.
- task_type: VARCHAR.
- description: TEXT.
- due_date: DATE.
- completed_at: TIMESTAMP, nullable.
- task_status: VARCHAR.
- created_at: TIMESTAMP.

## 5.9 ACTIVITY_LOGS

Columns:

- activity_id: UUID primary key.
- user_id: UUID foreign key.
- entity_type: VARCHAR.
- entity_id: UUID.
- action: VARCHAR.
- description: TEXT.
- created_at: TIMESTAMP.

Use activity logs for important application operations.

Add appropriate:

- Primary keys.
- Foreign keys.
- Unique constraints.
- NOT NULL constraints.
- CHECK constraints.
- Indexes.
- Timestamps.

Use database transactions for operations involving multiple related records.

---

# PART 6: BUSINESS LOGIC

## 6.1 Survival Rate

Formula:

Survival Rate =
(Living Original Trees / Original Trees Planted) × 100

Example:

Original trees planted = 500

Living original trees = 420

Survival rate = 84%

Replacement trees must not be included as living original trees.

## 6.2 Tree Classification

Each tree must have a recorded condition.

Allowed statuses:

- ALIVE
- DEAD
- MISSING
- NEEDS_ATTENTION
- NEEDS_INSPECTION
- UNDER_REVIEW

Avoid silently converting an uninspected tree into a dead tree.

Unknown or uninspected records must be displayed separately.

## 6.3 Replacement Logic

Example:

Original tree:

TP-2027-000001

Status:

DEAD

Replacement tree:

TP-2027-000501

replacement_of:

Original tree UUID.

The replacement tree must have an independent inspection history.

## 6.4 Growth Calculation

Growth = Latest Height - Previous Height

Example:

Previous height = 30 cm

Latest height = 42 cm

Growth = 12 cm

Handle missing measurements correctly.

## 6.5 Maintenance Completion

Task Completion Rate =
(Completed Tasks / Total Due Tasks) × 100

Exclude cancelled tasks from the denominator.

Clearly define the reporting period.

## 6.6 Data Consistency

Use the latest accepted inspection or explicitly defined status-management rules to determine current tree condition.

Maintain a full history.

Do not allow a historical replacement record to change the original cohort's survival denominator.

---

# PART 7: REST API REQUIREMENTS

Use RESTful API design.

Base URL:

/api/v1

## Authentication

POST /auth/register

POST /auth/login

POST /auth/logout

POST /auth/refresh

POST /auth/forgot-password

POST /auth/reset-password

GET /auth/me

## Users

GET /users/me

PUT /users/me

PUT /users/me/password

GET /users

GET /users/:id

## Projects

POST /projects

GET /projects

GET /projects/:id

PUT /projects/:id

DELETE /projects/:id

POST /projects/:id/members

GET /projects/:id/members

DELETE /projects/:id/members/:userId

## Sites

POST /projects/:id/sites

GET /projects/:id/sites

GET /sites/:id

PUT /sites/:id

DELETE /sites/:id

## Trees

POST /trees

GET /trees

GET /trees/:id

PUT /trees/:id

GET /trees/:id/history

GET /trees/:id/inspections

GET /trees/:id/photos

POST /trees/:id/replacements

## Inspections

POST /inspections

GET /inspections

GET /inspections/:id

PUT /inspections/:id

POST /inspections/:id/submit

POST /inspections/:id/review

## Tasks

POST /tasks

GET /tasks

GET /tasks/:id

PUT /tasks/:id

POST /tasks/:id/complete

POST /tasks/:id/cancel

## Uploads

POST /uploads/images

DELETE /uploads/:id

## Analytics

GET /analytics/dashboard

GET /analytics/projects/:id

GET /analytics/survival

GET /analytics/species

GET /analytics/maintenance

## Reports

GET /reports/projects/:id

GET /reports/survival

GET /reports/inspections

GET /reports/maintenance

Support:

- Pagination.
- Search.
- Sorting.
- Filtering.
- Validation errors.
- Consistent JSON response format.
- Proper HTTP status codes.

Example successful response:

{
  "success": true,
  "message": "Tree registered successfully",
  "data": {
    "tree_code": "TP-2027-000001"
  }
}

Example error response:

{
  "success": false,
  "message": "Validation failed",
  "errors": []
}

---

# PART 8: SECURITY REQUIREMENTS

Implement:

1. Password hashing.
2. Authentication middleware.
3. Role-based access control.
4. Project membership authorization.
5. Input validation.
6. SQL injection prevention using parameterized queries.
7. XSS prevention.
8. CSRF protection where applicable.
9. Secure HTTP headers.
10. Rate limiting.
11. File upload validation.
12. Restricted CORS.
13. Environment variable management.
14. Secure error handling.
15. Database backup guidance.
16. Audit logs.

Never expose:

- Database credentials.
- JWT secrets.
- Cloudinary secrets.
- Private API keys.
- Password hashes.
- Private project records.

Create an .env.example file containing placeholders, not actual secrets.

---

# PART 9: NOTIFICATIONS AND AUTOMATION

Implement an initial in-app notification system.

Notification types:

- New task assigned.
- Maintenance due.
- Task overdue.
- Inspection reminder.
- Inspection submitted.
- Inspection reviewed.
- Project invitation.

Create a backend scheduled job for overdue task identification.

Email and push notifications may be added as optional integrations.

Do not pretend an email or SMS has been sent unless the relevant provider is actually configured and confirms delivery.

---

# PART 10: OFFLINE AND PWA REQUIREMENTS

Make the application PWA-ready.

Create:

- manifest.json
- service-worker.js
- Application icons.
- Offline fallback page.

Use IndexedDB for structured offline data.

Initial offline capabilities:

- View previously cached permitted records.
- Save draft inspections.
- Save draft maintenance updates.
- Queue changes for synchronization.

When connectivity returns:

- Synchronize queued changes.
- Prevent duplicate submissions.
- Handle conflicts.
- Display synchronization status.

Do not cache sensitive authentication responses or private records indiscriminately.

---

# PART 11: TESTING REQUIREMENTS

Create automated backend tests using an appropriate testing framework such as Vitest or Jest and Supertest.

Test the following:

1. User registration.
2. Duplicate email rejection.
3. User login.
4. Invalid password rejection.
5. Unauthorized API access.
6. Role-based permission checks.
7. Project creation.
8. Project membership.
9. Tree registration.
10. Unique Tree ID generation.
11. Duplicate Tree ID prevention.
12. Tree inspection creation.
13. Inspection history.
14. Photograph upload validation.
15. Maintenance task creation.
16. Task completion.
17. Replacement tree creation.
18. Survival calculations.
19. Search and filtering.
20. Report generation.

Critical acceptance scenario:

- Register 500 original trees.
- Record 420 living original trees.
- Record 50 dead original trees.
- Leave 30 trees unconfirmed.
- Register 40 replacement trees.

Expected result:

Original survival rate = 84%.

Replacement tree count = 40.

Unconfirmed tree count = 30.

The system must not count replacements as original tree survival.

Also test multiple simultaneous tree registrations to ensure unique Tree IDs.

---

# PART 12: SOFTWARE REQUIREMENTS

## Development software

1. Visual Studio Code or another suitable code editor.
2. OpenCode.
3. Node.js LTS.
4. npm.
5. PostgreSQL.
6. Git.
7. GitHub account.
8. Modern web browser.
9. Database management tool such as pgAdmin.
10. Postman or an equivalent API testing tool.

## External services

1. Cloudinary account for image storage.
2. Hosting provider for deployment.
3. Domain name, optional.
4. OpenStreetMap-compatible map tile service.

Use environment variables for all external service credentials.

## Suggested project dependencies

Frontend:

- Leaflet.
- Chart.js.

Backend:

- express.
- pg.
- bcrypt.
- jsonwebtoken.
- multer.
- cloudinary.
- helmet.
- cors.
- express-rate-limit.
- zod.
- dotenv.
- cookie-parser.

Development/testing:

- nodemon.
- vitest or jest.
- supertest.

Choose compatible stable versions and document the selected versions.

---

# PART 13: EXPECTED PROJECT STRUCTURE

TreeProof/

frontend/

- index.html
- login.html
- register.html
- dashboard.html
- projects.html
- create-project.html
- trees.html
- add-tree.html
- tree-details.html
- inspections.html
- tasks.html
- map.html
- analytics.html
- reports.html
- profile.html
- settings.html

assets/

- css/
- js/
- images/
- icons/

backend/

- src/
  - config/
  - controllers/
  - middleware/
  - models/
  - routes/
  - services/
  - validators/
  - utils/
  - jobs/
  - app.js
  - server.js
- database/
  - migrations/
  - seeds/
  - schema.sql
- tests/
- package.json

docs/

- PRD.md
- ARCHITECTURE.md
- DATABASE.md
- API.md
- INSTALLATION.md
- USER_GUIDE.md

Root files:

- README.md
- .gitignore
- .env.example
- docker-compose.yml
- package.json

You may adjust the structure if a better maintainable architecture is justified, but document the changes.

---

# PART 14: DEVELOPMENT PHASES

Develop in the following order.

PHASE 1: Project setup

- Initialize frontend.
- Initialize backend.
- Configure PostgreSQL.
- Establish environment configuration.
- Configure development scripts.

PHASE 2: Authentication

- Registration.
- Login.
- Logout.
- User profile.
- Authorization middleware.

PHASE 3: Project management

- Create projects.
- Update projects.
- Manage members.
- Create plantation sites.

PHASE 4: Tree management

- Register trees.
- Generate IDs.
- Search trees.
- Tree details.
- Tree history.

PHASE 5: Inspection management

- Inspection forms.
- Inspection records.
- Image uploads.
- Review status.
- Growth measurements.

PHASE 6: Maintenance

- Caretakers.
- Task assignment.
- Task completion.
- Replacement tracking.

PHASE 7: Analytics

- Survival calculations.
- Charts.
- Dashboards.
- Reports.

PHASE 8: Advanced capabilities

- Interactive maps.
- PWA.
- Offline functionality.
- Notifications.

PHASE 9: Testing and deployment

- Automated tests.
- Security testing.
- Responsive testing.
- Production configuration.
- Deployment documentation.

---

# PART 15: MASTER OPENCODE DEVELOPMENT PROMPT

You are a senior full-stack software architect, UI/UX designer, database engineer, backend developer, frontend developer, security engineer and software tester.

Your task is to build a complete production-oriented software application called:

TREEPROOF – TREE PLANTATION & SURVIVAL MONITORING SYSTEM.

You must use this PRD as the primary product specification.

## YOUR MISSION

Build a fully functional full-stack application, not a static website, not a UI-only prototype and not a collection of disconnected HTML pages.

The application must have:

- A complete responsive frontend.
- A working backend.
- A PostgreSQL database.
- Authentication.
- Authorization.
- Project management.
- Tree registration.
- Tree monitoring.
- Inspections.
- Photographs.
- Maintenance tasks.
- Replacement tracking.
- Survival analytics.
- Reports.
- Maps.
- Testing.
- Documentation.

## DEVELOPMENT RULES

1. First inspect the existing project directory.
2. Never delete existing user files without permission.
3. Create a clear implementation plan.
4. Establish the architecture.
5. Create the database schema and migrations.
6. Implement the backend.
7. Implement the frontend.
8. Connect frontend and backend using real API endpoints.
9. Test every major workflow.
10. Fix errors before declaring completion.

## IMPORTANT CODE QUALITY RULES

- Write readable, modular and maintainable code.
- Use meaningful variable names.
- Avoid unnecessary duplication.
- Use reusable components or shared frontend modules where appropriate.
- Keep secrets in environment variables.
- Never hardcode passwords or production credentials.
- Never store plaintext passwords.
- Use parameterized SQL queries.
- Validate frontend and backend inputs.
- Implement proper error handling.
- Avoid fake buttons and nonfunctional links.
- Avoid placeholder functionality presented as complete functionality.
- Do not use hardcoded dashboard numbers when live database data is expected.
- Do not use browser localStorage as a substitute for the production database.
- Keep the application responsive.
- Maintain accessibility.
- Document important technical decisions.

## DATABASE RULES

Create a real PostgreSQL schema with appropriate relationships, constraints and indexes.

Use UUID primary keys.

Ensure that tree registration generates unique Tree IDs safely.

Maintain inspection history.

Keep replacement trees separate from original trees.

Use transactions for related database changes.

## SECURITY RULES

Implement proper authentication and authorization.

Users must only access data permitted by their roles and project memberships.

Do not expose private information through public APIs.

Never expose secrets to frontend code.

## FUNCTIONALITY RULES

Every visible interactive control must work.

Every form must validate.

Every successful operation must persist data.

Every list must retrieve real data from the backend.

Every dashboard must retrieve actual statistics.

Every chart must use actual API data.

Every restricted action must enforce permissions on the backend.

## DEVELOPMENT EXECUTION

Do not attempt to generate the entire application in one enormous file.

Build it module by module.

After completing each phase:

1. Run the application.
2. Check errors.
3. Run relevant tests.
4. Fix issues.
5. Update documentation.
6. Record completed features.
7. Continue to the next phase.

If a required external service is not configured, create a clear configuration requirement and a safe development fallback. Do not pretend the external service is operational.

Create seed data for demonstration, clearly labelled as sample data.

## REQUIRED FINAL DELIVERABLES

When development is complete, provide:

1. Complete source code.
2. Frontend files.
3. Backend files.
4. Database migrations.
5. Database seed scripts.
6. API implementation.
7. Authentication implementation.
8. Responsive interface.
9. Automated tests.
10. .env.example.
11. README.md.
12. Installation guide.
13. Database documentation.
14. API documentation.
15. Deployment instructions.
16. Known limitations.
17. Feature completion report.

## FINAL ACCEPTANCE CRITERIA

TreeProof is not complete until a user can:

1. Register an account.
2. Log in.
3. Create a plantation project.
4. Add a plantation site.
5. Register a tree.
6. Receive a unique Tree ID.
7. View the tree's profile.
8. Submit an inspection.
9. Upload a photograph.
10. Record tree measurements.
11. Assign a maintenance task.
12. Complete a task.
13. Record a dead tree.
14. Register a replacement tree.
15. View updated survival statistics.
16. View a project dashboard.
17. Search and filter tree records.
18. Generate a report.
19. Use the interface on a mobile device.

The survival calculation must correctly distinguish original trees, replacements and unconfirmed trees.

Start by inspecting the workspace and preparing the implementation plan. Then begin development phase by phase.

Do not stop after producing a plan. Continue implementing, testing and documenting the application until the deliverables are completed or an actual blocker requires user input.

END OF MASTER PROMPT.

---

# PART 16: COMPLETION REPORT FORMAT

At the end, generate a report containing:

- Completed modules.
- Pending modules.
- Frontend implementation status.
- Backend implementation status.
- Database implementation status.
- Authentication status.
- API status.
- Test results.
- Security checks.
- Deployment readiness.
- Required external configuration.
- Known bugs.
- Next recommended development steps.

Never mark an incomplete or untested feature as completed.
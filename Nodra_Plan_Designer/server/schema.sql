CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL, display_name text NOT NULL,
 password_hash text NOT NULL, enabled boolean NOT NULL DEFAULT true, created_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX users_name ON users (lower(username));
CREATE TABLE groups (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL);
CREATE TABLE user_groups (
 user_id uuid REFERENCES users ON DELETE CASCADE, group_id uuid REFERENCES groups ON DELETE CASCADE,
 PRIMARY KEY(user_id,group_id)
);
CREATE TABLE roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL, builtin boolean NOT NULL DEFAULT false);
CREATE TABLE permissions (code text PRIMARY KEY);
CREATE TABLE role_permissions (role_id uuid REFERENCES roles ON DELETE CASCADE, permission text REFERENCES permissions, PRIMARY KEY(role_id,permission));
CREATE TABLE user_sessions (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, id uuid UNIQUE DEFAULT gen_random_uuid()
);
CREATE INDEX sessions_by_user ON user_sessions(user_id);
CREATE TABLE buildings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL, latitude double precision, longitude double precision, created_at timestamptz DEFAULT now());
CREATE TABLE floors (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), building_id uuid NOT NULL REFERENCES buildings,
 name text NOT NULL, sort_order int DEFAULT 0, UNIQUE(building_id,name)
);
CREATE TABLE plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_id text UNIQUE NOT NULL, floor_id uuid NOT NULL REFERENCES floors,
 name text NOT NULL, ceiling_height double precision, is_sample boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
 deleted_at timestamptz, created_by uuid REFERENCES users
);
CREATE TABLE user_preferences (
 user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, theme text DEFAULT 'dark' CHECK(theme IN ('dark','light')),
 language text DEFAULT 'fa' CHECK(language IN ('fa','en')), last_plan_id uuid REFERENCES plans
);
CREATE TABLE cameras (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL, name text NOT NULL, camera_type text NOT NULL,
 brand text, model text, serial_number text, latitude double precision CHECK(latitude BETWEEN -90 AND 90),
 longitude double precision CHECK(longitude BETWEEN -180 AND 180), altitude double precision,
 status text NOT NULL DEFAULT 'unconfigured', is_enabled boolean NOT NULL DEFAULT false, last_seen_at timestamptz,
 created_at timestamptz DEFAULT now(), CHECK((latitude IS NULL)=(longitude IS NULL))
);
CREATE TABLE access_scopes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), building_id uuid UNIQUE REFERENCES buildings, floor_id uuid UNIQUE REFERENCES floors,
 plan_id uuid UNIQUE REFERENCES plans, camera_id uuid UNIQUE REFERENCES cameras,
 CHECK(num_nonnulls(building_id,floor_id,plan_id,camera_id)=1)
);
CREATE TABLE user_roles (
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, role_id uuid NOT NULL REFERENCES roles ON DELETE CASCADE,
 scope_id uuid REFERENCES access_scopes, UNIQUE NULLS NOT DISTINCT(user_id,role_id,scope_id)
);
CREATE TABLE group_roles (
 group_id uuid NOT NULL REFERENCES groups ON DELETE CASCADE, role_id uuid NOT NULL REFERENCES roles ON DELETE CASCADE,
 scope_id uuid REFERENCES access_scopes, UNIQUE NULLS NOT DISTINCT(group_id,role_id,scope_id)
);
CREATE TABLE plan_elements (
 plan_id uuid REFERENCES plans ON DELETE CASCADE, id text NOT NULL, type text NOT NULL, sort_order integer NOT NULL,
 x double precision NOT NULL, y double precision NOT NULL, rotation double precision, scale double precision, transparency double precision,
 number integer, properties jsonb NOT NULL, PRIMARY KEY(plan_id,id)
);
CREATE TABLE element_connections (
 plan_id uuid NOT NULL, element_id text NOT NULL, host_element_id text NOT NULL,
 connection_type text CHECK(connection_type IN ('mount','opening')), position_t double precision CHECK(position_t BETWEEN 0 AND 1),
 start_t double precision, end_t double precision, side int CHECK(side IN (-1,1)),
 PRIMARY KEY(plan_id,element_id,connection_type),
 FOREIGN KEY(plan_id,element_id) REFERENCES plan_elements ON DELETE CASCADE,
 FOREIGN KEY(plan_id,host_element_id) REFERENCES plan_elements ON DELETE CASCADE,
 CHECK(element_id<>host_element_id), CHECK(start_t>=0 AND start_t<end_t AND end_t<=1)
);
CREATE TABLE rack_components (
 plan_id uuid, rack_element_id text, sort_order int, component_type text NOT NULL,
 PRIMARY KEY(plan_id,rack_element_id,sort_order), FOREIGN KEY(plan_id,rack_element_id) REFERENCES plan_elements ON DELETE CASCADE
);
CREATE TABLE plan_revisions (
 plan_id uuid REFERENCES plans, version int, document jsonb NOT NULL, saved_by uuid REFERENCES users, saved_at timestamptz DEFAULT now(),
 PRIMARY KEY(plan_id,version)
);
CREATE TABLE camera_placements (
 camera_id uuid NOT NULL REFERENCES cameras, plan_id uuid, element_id text, position_z double precision,
 direction double precision, fov double precision, tilt double precision, coverage_range double precision,
 PRIMARY KEY(plan_id,element_id), FOREIGN KEY(plan_id,element_id) REFERENCES plan_elements ON DELETE CASCADE
);
CREATE INDEX placement_camera ON camera_placements(camera_id);
CREATE VIEW camera_coordinates AS SELECT cp.*, pe.x AS position_x, pe.y AS position_y, cam.longitude,cam.latitude,cam.altitude
 FROM camera_placements cp JOIN plan_elements pe ON pe.plan_id=cp.plan_id AND pe.id=cp.element_id JOIN cameras cam ON cam.id=cp.camera_id;
CREATE TABLE camera_connections (
 camera_id uuid PRIMARY KEY REFERENCES cameras, endpoint text NOT NULL, credentials text NOT NULL,
 interval_seconds integer NOT NULL DEFAULT 300 CHECK(interval_seconds BETWEEN 60 AND 86400),
 next_capture_at timestamptz NOT NULL DEFAULT now(), retention_days int CHECK(retention_days BETWEEN 1 AND 3650), updated_at timestamptz DEFAULT now()
);
CREATE INDEX camera_due ON camera_connections(next_capture_at);
CREATE TABLE camera_snapshots (
 id bigint GENERATED ALWAYS AS IDENTITY, camera_id uuid NOT NULL REFERENCES cameras,
 captured_at timestamptz NOT NULL DEFAULT now(), image_data bytea NOT NULL, image_format text NOT NULL DEFAULT 'jpeg',
 width int NOT NULL, height int NOT NULL, file_size int GENERATED ALWAYS AS (octet_length(image_data)) STORED,
 PRIMARY KEY(captured_at,id)
) PARTITION BY RANGE(captured_at);
CREATE INDEX camera_history ON camera_snapshots(camera_id,captured_at DESC);
CREATE TABLE camera_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, camera_id uuid NOT NULL REFERENCES cameras,
 event text NOT NULL, occurred_at timestamptz DEFAULT now()
);
CREATE TABLE audit_logs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid REFERENCES users, action text NOT NULL,
 subject text, created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO permissions VALUES ('plan.view'),('plan.edit'),('plan.create'),('plan.delete'),('camera.manage'),('snapshot.view'),('audit.view'),('users.manage');
INSERT INTO roles(name,builtin) VALUES ('مدیر کل',true),('طراح',true),('اپراتور',true),('مشاهده‌گر',true);
INSERT INTO role_permissions
 SELECT id,code FROM roles CROSS JOIN permissions WHERE name='مدیر کل' OR code='plan.view'
 OR (name='طراح' AND code IN ('plan.edit','plan.create')) OR (name='اپراتور' AND code='snapshot.view');

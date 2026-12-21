BEGIN;
CREATE TABLE users (
 id serial PRIMARY KEY, username varchar(40) NOT NULL, email varchar(254) NOT NULL,
 hashed_password text NOT NULL, role text NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
 created_at timestamptz DEFAULT now());
CREATE UNIQUE INDEX username_unique ON users(lower(username));
CREATE UNIQUE INDEX email_unique ON users(lower(email));
CREATE TABLE volunteers (
 id serial PRIMARY KEY,user_id int UNIQUE NOT NULL REFERENCES users, name varchar(80) NOT NULL,
 city varchar(100) NOT NULL,country varchar(100) NOT NULL,skills text DEFAULT '',created_at timestamptz DEFAULT now());
CREATE TABLE events (
 id serial PRIMARY KEY,title varchar(120) NOT NULL,description varchar(1000) NOT NULL,
 city varchar(100) NOT NULL,country varchar(100) NOT NULL,event_date date NOT NULL,
 capacity int NOT NULL CHECK(capacity BETWEEN 1 AND 500),
 lat float8 CHECK(abs(lat)<=90),lng float8 CHECK(abs(lng)<=180), CHECK((lat IS NULL)=(lng IS NULL)),
 created_at timestamptz DEFAULT now(), UNIQUE(title,city,event_date));
CREATE TABLE reports (
 id serial PRIMARY KEY,owner_id int NOT NULL REFERENCES users,
 title varchar(120) NOT NULL,description text NOT NULL,category text NOT NULL CHECK(category IN ('Waste','Air','Water','Green space','Other')),
 city varchar(100) NOT NULL,country varchar(100) NOT NULL,
 severity int DEFAULT 2 NOT NULL CHECK(severity BETWEEN 1 AND 5),
 lat float8 CHECK(abs(lat)<=90),lng float8 CHECK(abs(lng)<=180), CHECK((lat IS NULL)=(lng IS NULL)),
 status text NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','In Progress','Resolved')),
 assigned_volunteer_id int REFERENCES volunteers ON DELETE SET NULL,
 created_at timestamptz DEFAULT now(),resolved_at timestamptz);
CREATE TABLE registrations(event_id int REFERENCES events, volunteer_id int REFERENCES volunteers ON DELETE CASCADE,PRIMARY KEY(event_id,volunteer_id));
CREATE TABLE confirmations(report_id int REFERENCES reports ON DELETE CASCADE,user_id int REFERENCES users,PRIMARY KEY(report_id,user_id));
CREATE TABLE coins(id serial PRIMARY KEY,user_id int NOT NULL REFERENCES users,reason text NOT NULL,ref_id int NOT NULL,amount int NOT NULL,created_at timestamptz DEFAULT now(),UNIQUE(user_id,reason,ref_id));
CREATE TABLE rounds(id serial PRIMARY KEY,user_id int NOT NULL REFERENCES users,day date NOT NULL,items int[] NOT NULL,score int,UNIQUE(user_id,day));
CREATE TABLE rewards(id serial PRIMARY KEY,code text UNIQUE NOT NULL,title text NOT NULL,partner text NOT NULL,description text NOT NULL,cost int NOT NULL CHECK(cost>0),stock int CHECK(stock>=0),active boolean DEFAULT true);
CREATE TABLE redemptions(id serial PRIMARY KEY,user_id int REFERENCES users,reward_id int REFERENCES rewards,code text UNIQUE,cost int,created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_events_date ON events(event_date);
CREATE INDEX IF NOT EXISTS idx_reports_owner ON reports(owner_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_assigned ON reports(assigned_volunteer_id);
CREATE INDEX IF NOT EXISTS idx_coins_user_created ON coins(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_redemptions_user ON redemptions(user_id);
COMMIT;

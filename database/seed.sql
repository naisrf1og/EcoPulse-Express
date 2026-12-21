BEGIN;
INSERT INTO events(title,description,city,country,event_date,capacity,lat,lng) VALUES
('Almaty Park Cleanup','Collect litter near the central park gates.','Almaty','Kazakhstan',current_date+7,25,43.26,76.97),
('Tree Planting Weekend','Help plant native trees in the school garden.','Almaty','Kazakhstan',current_date+10,18,43.225,76.956),
('Sairan Lake Cleanup','Sort shoreline litter and record plastic waste.','Almaty','Kazakhstan',current_date+12,30,43.239,76.87),
('Esil River Walk','Map polluted areas along the riverbank.','Astana','Kazakhstan',current_date+14,20,51.14,71.42),
('Bike Repair Day','Repair bikes with local mechanics.','Astana','Kazakhstan',current_date+16,15,51.13,71.43),
('Compost Workshop','Build a compost bin for a community garden.','Shymkent','Kazakhstan',current_date+18,12,42.32,69.59),
('Paper Collection','Collect newspapers for recycling at the library.','Karaganda','Kazakhstan',current_date+20,24,49.8,73.1),
('Air Quality Walk','Measure air quality on walking routes.','Almaty','Kazakhstan',current_date+22,16,43.25,76.94),
('Seed Exchange','Share native seeds and learn planting techniques.','Taraz','Kazakhstan',current_date+24,40,42.9,71.37),
('Caspian Coast Cleanup','Remove litter from the public beach.','Aktau','Kazakhstan',current_date+26,36,43.65,51.15);
INSERT INTO rewards(code,title,partner,description,cost,stock) VALUES
('eco_lecture','Eco lecture','EcoPulse','Online lecture ticket',40,null),
('coffee_own_cup','Reusable cup','Campus cafe','Bring your cup',60,50),
('bike_30','Bike ride','Bike club','30 minute ride',80,100),
('eco_bag','Eco bag','Green shop','Cotton tote',120,30),
('tree','Plant a tree','Green city','Sponsor a sapling',200,15);
COMMIT;

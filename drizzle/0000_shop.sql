CREATE TABLE products(id TEXT PRIMARY KEY,brand TEXT NOT NULL,name TEXT NOT NULL,color TEXT NOT NULL,price INTEGER NOT NULL CHECK(price>0),image TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE stock(product TEXT NOT NULL REFERENCES products(id),size INTEGER NOT NULL,qty INTEGER NOT NULL CHECK(qty>=0),PRIMARY KEY(product,size));
--> statement-breakpoint
CREATE TABLE orders(id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, name TEXT NOT NULL,address TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Placed', created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, user_id TEXT);
--> statement-breakpoint
CREATE TABLE lines(order_id TEXT NOT NULL REFERENCES orders(id),product TEXT NOT NULL,size INTEGER NOT NULL,qty INTEGER NOT NULL CHECK(qty>0),price INTEGER NOT NULL,name TEXT NOT NULL,PRIMARY KEY(order_id,product,size));
--> statement-breakpoint
CREATE TRIGGER reserve BEFORE INSERT ON lines BEGIN SELECT CASE WHEN COALESCE((SELECT qty FROM stock WHERE product=NEW.product AND size=NEW.size),0)<NEW.qty THEN RAISE(ABORT,'stock unavailable') END; UPDATE stock SET qty=qty-NEW.qty WHERE product=NEW.product AND size=NEW.size; END;
--> statement-breakpoint
CREATE TRIGGER restore AFTER UPDATE OF status ON orders WHEN NEW.status='Cancelled' AND OLD.status!='Cancelled' BEGIN UPDATE stock SET qty=qty+(SELECT qty FROM lines WHERE order_id=NEW.id AND product=stock.product AND size=stock.size) WHERE EXISTS(SELECT 1 FROM lines WHERE order_id=NEW.id AND product=stock.product AND size=stock.size); END;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE COLLATE NOCASE,password_hash TEXT NOT NULL,created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS login_attempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL DEFAULT 0,reset_at INTEGER NOT NULL);

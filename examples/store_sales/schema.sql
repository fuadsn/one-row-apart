CREATE TABLE products (
    store_id INTEGER NOT NULL,
    sku TEXT NOT NULL,
    PRIMARY KEY (store_id, sku)
);
CREATE TABLE sales (
    store_id INTEGER NOT NULL,
    sku TEXT NOT NULL,
    units INTEGER NOT NULL CHECK (units > 0),
    FOREIGN KEY (store_id, sku) REFERENCES products (store_id, sku)
);

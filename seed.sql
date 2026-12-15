INSERT INTO categories(id,name,sort) VALUES('c1','مطاعم',1),('c2','سوبر ماركت',2);
INSERT INTO stores(id,category_id,name,description,phone,address,commission_pct) VALUES('s1','c1','مطعم النيل','مأكولات شرقية','01000000001','المنصورة',12);
INSERT INTO products(id,store_id,name,price,sale_price) VALUES('p1','s1','وجبة كفتة',120,100),('p2','s1','سلطة',30,NULL);
INSERT INTO delivery_zones(id,name,city,fee,min_order) VALUES('z1','وسط البلد','المنصورة',15,50);

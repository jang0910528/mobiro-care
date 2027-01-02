-- 모비로 앱(안드로이드)에서 온 방문이 앱 이름 그대로 '다른 사이트'에 쌓이던 것을 모비로 앱으로 옮긴다
UPDATE check_visits SET source='mobiro_app',via='inapp',ref=NULL WHERE source ~ '^com\.[a-z0-9_.]*mobiro(\.|$)';

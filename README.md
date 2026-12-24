# Hole.karlsruhe

Ein im Browser spielbares 3D-Spiel im Stil von **Hole.io**, das in einer stilisierten Low-Poly-Version der Karlsruher **Fächerstadt** spielt. Komplett prozedural mit Three.js erstellt – ohne Build-Schritt, ohne externe Texturen, Modelle oder Audio-Dateien.

## Spielidee

Starte als kleines Loch auf den Straßen von Karlsruhe und verschlinge Poller, Laternen, E-Scooter, Fahrräder, Autos, Straßenbahnen und ganze Häuser, bis du groß genug für die Wahrzeichen der Stadt bist:

- **Marktbrunnen** (Stufe 3)
- **Karlsruher Pyramide** (Stufe 3)
- **Rathaus** (Stufe 4)
- **Evangelische Stadtkirche** (Stufe 4)
- **Ettlinger Tor** (Stufe 4)
- **ZKM** (Stufe 5)
- **Schloss Karlsruhe** (Stufe 5)

## Spielmodi

- **Mit Bots (Battle):** Du trittst gegen 7 clevere KI-Bots mit Karlsruher Persönlichkeiten an. Größere Löcher können deutlich kleinere Löcher verschlucken (+großer Punktebonus, 3 Sekunden Respawn mit kurzer Unverwundbarkeit). Live-Rangliste oben rechts.
- **Ohne Bots (Solo):** Erkunde Karlsruhe allein, räum so viel Prozent der Stadt wie möglich ab, verschlucke alle 7 Wahrzeichen und knacke deinen gespeicherten Highscore (`localStorage`).

Wählbare Rundendauer: **2 Min** (Standard) oder **3 Min**.

## Steuerung

- **Desktop:** Mauszeiger bewegt das Loch weich zur Cursor-Richtung – alternativ `WASD` oder Pfeiltasten.
- **Mobile / Tablet:** Virtueller Floating-Joystick durch Ziehen mit dem Finger auf dem Spielfeld.

## Lokal starten & GitHub Pages

Das Spiel besteht ausschließlich aus statischem HTML, CSS und Vanilla ES Modules (`./`-relative Pfade) mit Three.js per CDN-Importmap.

- **Lokal:** Starte einen einfachen HTTP-Server im Projektordner, z. B. `python3 -m http.server 8000` (oder VS Code Live Server), und öffne `http://localhost:8000/`.
- **GitHub Pages:** Aktiviere im Repository unter `Settings → Pages` als Source **Deploy from a branch**, Branch **`main`** und Ordner **`/ (root)`**. Das Spiel läuft danach direkt unter `/Hole.karlsruhe/`.
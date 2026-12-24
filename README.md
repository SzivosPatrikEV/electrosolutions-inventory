# Electro Solutions Leltár – mobil és eseménykezelő bővítés

Ez a projekt a feltöltött MySQL-es leltárprogramra épül. Megtartja a `products` táblát és a termékfelvitelt, hozzáadja a dolgozói belépést, eseményeket, kiadást, visszavételt és a felhasználóhoz kötött mozgásnaplót.

## Fontos adatbiztonság
- A régi adatbázist és a termékeket nem kell újraimportálni.
- A phpMyAdminban a meglévő `electrosolutions_inventory` adatbázis kiválasztása után futtasd le a `database-upgrade.sql` fájlt.
- A ZIP nem tartalmazza a korábbi `.env` fájlt. A saját `.env` fájlodat tartsd meg; ha nincs, másold a `.env.example` fájlt `.env` néven, és add meg a saját MAMP MySQL kapcsolati adataidat.
- A jelszavakat a program scrypt hash formában tárolja, nem olvasható szövegként. Az adminfelület sem tudja megjeleníteni őket.

## Indítás
1. Készíts biztonsági mentést az adatbázisról.
2. phpMyAdmin → `electrosolutions_inventory` → Importálás → `database-upgrade.sql`.
3. VS Code terminál:
   ```bash
   npm install
   npm start
   ```
4. Nyisd meg: `http://localhost:3000`.
5. Első indításkor létrehozható az első adminfiók. Adj meg egy egyedi dolgozói ID-t, nevet és legalább 10 karakteres jelszót.
6. Az admin belépés után a **Dolgozók** menüpontban vehet fel további dolgozókat.

## Telefonos elérés helyi hálózaton
- A Mac és a telefon legyen ugyanazon a Wi-Fi hálózaton.
- A Mac helyi IP-címével nyisd meg a programot, például `http://192.168.1.20:3000` (a címet a saját Maceden kell megnézni).
- Engedélyezd a macOS tűzfalán a Node.js bejövő kapcsolatát, ha a telefon nem éri el.
- Interneten keresztüli, cégen kívüli eléréshez ne tedd ki közvetlenül a fejlesztői szervert a nyilvános internetre; HTTPS-es, hitelesített tárhely/VPN és biztonságos üzemeltetés szükséges.

## Elkészült funkciók
- Egyedi dolgozói ID és jelszó; admin és leltározó szerepkör.
- Felhasználók adminisztrátori létrehozása.
- Terméklista és termékfelvitel a korábbi adatmezőkkel.
- Események létrehozása.
- Kiadás eseményre: raktárkészlet csökkentése és eseménykészlet növelése egy adatbázis-tranzakcióban.
- Visszavétel: esemény mennyiségének csökkentése és raktárkészlet növelése tranzakcióban.
- Minden kiadás/visszavétel naplózza a dolgozó ID-ját, nevét, időpontját, terméket és mennyiséget.
- Mobilra optimalizált felület, kezdőképernyőre menthető webalkalmazás-manifeszt.

## Még hátralévő fejlesztés
- Kamerás vonalkódolvasó.
- Esemény lezárása, részletes kimutatások és export.
- Éles, több telephelyről elérhető HTTPS-es telepítés.

## Megjegyzés
A jelenlegi verzióban a vonalkód a termékadatlapban tárolható és kereshető, de a telefon kamerájával történő beolvasás még nincs bekötve.

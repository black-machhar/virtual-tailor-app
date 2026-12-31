# Virtual Tailor

Shop software: a fabric library with photos and unique IDs, a live shirt + trouser preview on a model,
saved customer designs, printable QR labels for the physical swatches, and a compare screen.

## Start it (Windows)

1. Install **Node.js** (LTS) from nodejs.org. MongoDB must be running (you already have it).
2. Double-click **start.bat**. The first time it installs what it needs, then opens http://localhost:3000.
3. Optional, first time only: open a terminal in this folder and run `npm run seed`
   to add 4 sample fabrics (the 4 photos you used so far). Rename or delete them later in the app.

No MongoDB? Open `.env` and set `STORAGE=file`. Everything is then kept in `data/db.json`.

## Using it

| Screen | What you do |
|---|---|
| **Fabrics** | **+ Add fabric**: choose a photo (or take one with a phone), type a name, press Save. The app gives it a unique ID: `SH-001, SH-002...` for shirts, `TR-001...` for trousers. IDs are never reused, even if you delete a fabric. The colour is read from the photo. |
| **Studio** | Click a shirt fabric and a trouser fabric: the model updates. Enter customer name, phone, notes, status. **Save design** gives it an ID like `VT-20261230-001` and stores the picture. **Save as new** keeps the old one and makes another. |
| **Designs** | All saved designs. Search by customer, phone, ID or fabric. Change status (Draft, Confirmed, In stitching, Ready, Delivered, Cancelled), open in studio, download the picture, **Print job sheet**. |
| **Compare** | Put 2-4 fabrics side by side with their details, or 2-3 designs. **True size** shows the photo at the real size of the cloth, so you can hold the physical swatch against the screen. Use **Calibrate screen** once (hold a ruler to the screen). |
| **Find box** (top) | Type an ID (`SH-004`, `VT-...`) or part of a name. |

### Comparing with the physical material

1. Add the fabric, then in **Fabrics** tick it and press **Print labels**. Stick the label on the swatch or roll.
2. Scanning the label's QR code with a phone opens that fabric's page (photo, colour, composition, stock, location).
3. In **Settings** (gear icon) set the address used in QR codes to this computer's network address,
   for example `http://192.168.1.20:3000`, and start the app with `HOST=0.0.0.0` in `.env`
   so phones in the shop can reach it. **Set `ADMIN_PASSWORD` when you do this.**
4. Fill in **Photo shows (cm wide)** for each fabric (for example 10 if your photo shows a 10 cm wide piece).
   Stripes and checks then appear at their real size on the model, and True size works on the Compare screen.

Screens show colours slightly differently from real cloth. Treat the preview as a guide and the physical swatch as the reference.

## Settings (`.env`)

| Setting | Meaning |
|---|---|
| `STORAGE` | `mongo` (default) or `file` |
| `MONGO_URI`, `MONGO_DB` | where MongoDB is (default `mongodb://127.0.0.1:27017`, database `virtual_tailor`) |
| `HOST` | `127.0.0.1` = this computer only; `0.0.0.0` = other devices in the shop can open it |
| `PORT` | default 3000 |
| `ADMIN_PASSWORD` | shop password. Empty = no password |

## Your data and backups

- Records: MongoDB database `virtual_tailor` (or `data/db.json` with `STORAGE=file`).
- Pictures: `data/uploads/` (fabric photos in `fabrics/`, design pictures in `designs/`).
- Back up both regularly: `mongodump --db virtual_tailor --out backup` and copy `data/uploads`.

## Changing the model or the look of the preview

- Model photo and masks: `public/assets/model.jpg`, `shirt_mask.png`, `trouser_mask.png`
  (same pixel size; masks are white where the garment is).
- Tuning values (shading, detail, sharpening, pattern scale): top of `public/js/engine.js`.
  `PX_PER_CM` (about 5.5) is the number of photo pixels per cm on the model; change it if stripes look too big or small at true size.

## Files

```
server.js            web server and API
src/store.js         MongoDB or file storage
src/auth.js          optional password
public/              the app (index.html, js/, css/, print.html, assets/)
seed/                the 4 sample fabrics
```

## Fixing a dull or coloured fabric photo

Phones often turn white cloth grey or give it a yellow/green cast. In the fabric form (Add fabric, or Edit on an existing fabric) a **Fix photo colour** panel appears once a photo is loaded:

- **Make it white** - for white fabric: brightens, removes the colour cast and evens out the lighting.
- **Auto brightness** - brightens a dark photo.
- **Pick a white spot** - click a place on the photo that should be white.
- Sliders: Brightness, Warmth, Tint, Even out lighting (removes dark corners and colour patches).
- **Reset** - back to the original photo.

The corrected photo is what gets saved, so the Studio, Compare and printouts all use it. The Match photos bulk tool applies no correction; fix those fabrics one by one with Edit.

## Using it on a phone

Open the app address on the phone (see "Using the app from other devices" above). The layout adapts to small screens: the menu moves to the bottom, the model stays pinned at the top of the Studio while you pick fabrics, and the fabric form fills the screen.

When adding a fabric, **Take photo** opens the phone camera directly; **Choose from gallery / files** picks an existing picture. Photos are made smaller on the phone before they are saved, so large camera photos upload quickly.

## Studio: pattern size and colour sliders

Under each fabric picker, **Adjust shirt / trouser pattern size and colour** opens these controls:

- **Pattern size** (20-400%) - smaller shows more repeats of the pattern, bigger shows fewer. Use it for stripes, checks and small prints when the photo only shows a small piece of the cloth. The text under it says how wide one photo is on the garment and how many fit across the chest.
- **Repeat style** - *Mirrored* hides the joins (good for plain or random cloth). *Straight copy* keeps the pattern direction (good for chevrons, arrows, stripes that must not flip).
- **Brightness, Warmth, Tint** - fine-tune the colour without editing the fabric.
- **Reset** puts the sliders back. **Remember this size for the fabric** saves the real width of the photo on the fabric, so every design uses that size from then on.

The slider settings are saved with each design and restored when it is opened again. Choosing a different fabric resets the sliders for that garment.

## Customers (measurement data book)

The **Customers** page is the shop's measurement register. You can add a person with only measurements, with no design or fabric.

- Each customer gets an ID (C-0001, C-0002 ...), name, surname, phone number, and all the shirt and trouser measurements (Length, Chest, Pet, Sit, Shoulder, Bai, Coller, Front / Kamar, Sit, Length, Moli, Ghutan, Galo, Jhang), a note for the shirt, a note for the trouser, and other notes. Choose inches or cm per customer.
- **Search** by name, surname, full name, or any part of the phone number. The box at the top of every page also understands a phone number or a customer ID (C-0001).
- **Print measurements** makes one A4 page with the customer's details and all measurements.
- **New design** on a customer opens the Studio with the name and phone filled in. In the Studio, **Choose from customers** does the same. The design is linked to the customer, and the customer page lists their designs.
- To change a measurement name, edit the list at the top of `public/js/customers.js` and `public/js/print.js`.

### Importing the old register
Settings (gear icon) -> One-time tools -> **Import customers from the old register (CSV)**. Export the old table `data` as CSV with the column names in the first row. People already in the book (same name, surname and phone) are skipped, so it is safe to import twice. Columns ending in `_s` become shirt measurements; the others become trouser measurements.

The old "Import names" and "Match photos" tools moved to the same place (Settings -> One-time tools).

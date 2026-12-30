# CHECKPOINT 360 — GIS Live Vehicle Tracking Command Center

**Code for the District – District Innovation Hackathon 2026**
**PS 2 – Digital Election Check Post & Vehicle Inspection Management System**
> *One District. Seven Corridors. One Intelligent Command System.*

---

## Disclaimer & Demonstration Data Notice

- All **20 vehicles**, **registration numbers**, **officers**, **phone numbers**, **alerts**, and **review flags** are **synthetic demonstration records**.
- All **7 check-post locations** are **illustrative demonstration positions** and are not officially designated police checkpoints.
- Road corridor geometry is **real OpenStreetMap road-following geometry** fetched via OSRM and bundled locally at [`backend/app/data/shivamogga_routes.json`](backend/app/data/shivamogga_routes.json) so the demo runs smoothly and reliably.
- A **suspicious vehicle flag** is strictly a **supervisory review flag**, not a determination of guilt or automatic enforcement action. All decisions remain subject to applicable law and authorized officer review.
- Visual identity is inspired by district policing command centers and does **not** represent official Karnataka Police endorsement.

---

## Demonstration Credentials

| Role | Username | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| **District Senior Officer (Admin)** | `admin` | `Admin@123` | Full command access, flag vehicles, **clear review flags**, **add/edit check posts**, manage proximity radius, audit logs |
| **Check Post Officer** | `officer` | `Officer@123` | Live GIS tracking, view details & alerts, **flag vehicles for supervisory review**, upload evidence |

*(Passwords are hashed with salted PBKDF2-HMAC-SHA256 in SQLite.)*

---

## Exact PowerShell Launch Commands

### Option 1: One-click PowerShell Launcher

```powershell
cd C:\Users\mteju\CHECKPOINT-360
.\start.ps1
```

### Option 2: Run Backend & Frontend Manually (Two Terminals)

**Terminal 1 — FastAPI Backend (`http://127.0.0.1:8000`):**

```powershell
cd C:\Users\mteju\CHECKPOINT-360\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**Terminal 2 — React + Vite Frontend (`http://localhost:5173`):**

```powershell
cd C:\Users\mteju\CHECKPOINT-360\frontend
npm run dev
```

Open **http://localhost:5173** in your browser.

*(Optional) Refresh real OpenStreetMap road geometry from OSRM:*

```powershell
cd C:\Users\mteju\CHECKPOINT-360
python backend\fetch_routes.py
```

---

## Key Capabilities

- **Secure Login & RBAC**: Full-screen dark navy login page with Shivamogga 7-corridor radar backdrop, show/hide password, Remember Me, hashed credentials, and JWT authorization.
- **Realistic Shivamogga GIS Map**: OpenStreetMap road map + Esri satellite layer toggle, town reference labels, 7 real OSRM road-following corridors (toggleable layers), fullscreen/zoom/reset controls, tile-unavailable fallback banner, and map legend.
- **Live Tracking of 20 Vehicles**: Exact distribution — **8 Cars, 5 Bikes, 4 Trucks, 3 Buses** (`VH-001`–`VH-020`) — with custom rotated SVG vehicle icons, directional heading arrows, registration pills, status colors (**Green** Normal, **Red + pulsing halo** Suspicious, **Amber** Under Review / Near Check Post, **Blue** Selected), and smooth 60fps interpolation between **10-second WebSocket GPS updates**.
- **Explainable Suspicious Vehicle Detection**: Initially **16 Normal, 3 Suspicious (`VH-009`, `VH-013`, `VH-016`), 1 Under Review (`VH-018`)**. Officers can flag any vehicle with reason & evidence attachment; Senior Officers can clear flags with full audit logging.
- **7 Check Posts + Dynamic 8th Check Post**: `CP-01`–`CP-07` with configurable proximity radii, officer profiles, nearby/suspicious vehicle lists, and interactive **click-on-map coordinate picker** to add `CP-08` live during the presentation.
- **Command Dashboard, Tracking History, Alerts & Analytics**: All statistics computed directly from SQLite backend data, replayable GPS breadcrumb trails, live alert center with acknowledge/resolve, 6 Recharts visualizations, CSV export, and supervisory audit logs.

---

## 12-Step Judge Demonstration Walkthrough

1. Open `http://localhost:5173` — show the **CHECKPOINT 360** login page.
2. Sign in as **District Senior Officer** (`admin` / `Admin@123`).
3. Explore the **Shivamogga GIS Map** and open the **7 Corridors** toggle menu.
4. Click **CP-01** (`Shivamogga Central Check Post`) to inspect station details and officer info.
5. Show all **20 custom vehicle icons** (Cars, Bikes, Trucks, Buses) moving along real Shivamogga highways.
6. Observe the **10-second WebSocket update** (or click **Step Now** / change speed to `2x`/`4x` for rapid demo).
7. Click **VH-013** (`KA-14-AB-0013`) to display the prominent red cash-related supervisory review flag.
8. Open the **Live Alert Center** (bell icon or right panel) showing the active alert awaiting review.
9. Click a normal vehicle (e.g., **VH-004**) to contrast its green symbol and routine telemetry.
10. Point out proximity alerts when a vehicle enters any check post's dashed radius circle.
11. Click **Add Check Post** (Admin), click on the South corridor near Umblebailu to pick coordinates, and save **CP-08**.
12. Open **Command Dashboard** and **Reports** to show live updated vehicle/check-post counts, charts, and audit logs.

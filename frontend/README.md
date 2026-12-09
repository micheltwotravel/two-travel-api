# Frontend — two.travel 2.0

The public website. It talks to the API in [`../backend`](../backend) (`/v1/...` endpoints).

Design source: Figma "Two Travel Website 2.0".

## Page templates designed so far

| Template | Status | API it uses |
|---|---|---|
| Home, villa listing, villa page, experiences/boats, 6-step checkout, trip page | Staging screens currently served by the API from `backend/public/site/` (to be moved here) | `GET /v1/villas`, `GET /v1/villas/:slug`, `POST /v1/quotes`, `POST /v1/bookings`, … |
| **Manage booking** — airline-style lookup by booking code `TT-XXXXX`. States: search, "booking not found", results with trip details. "Manage booking" link in header and footer. | Designed (Dec 9, 2026) | `GET /v1/bookings/:code?token=` (lookup by code alone still to be decided) |
| **Occasion template** — reusable landing for trip types (bachelor party, bachelorette party, family trip): hero, day-by-day itinerary with tabs, recommended villas, experiences, FAQ, enquiry form. Desktop built in Figma with the Bachelor party example. | Designed (Dec 9, 2026), desktop only | `GET /v1/pages/*` (CMS), `GET /v1/villas`, `GET /v1/experiences`, `POST /v1/leads` |

## Not decided yet

- Framework (the staging screens are plain HTML/CSS/JS).
- Whether Manage booking can look up a reservation with the code alone or needs the email/token too.
- Mobile versions of the two new templates.

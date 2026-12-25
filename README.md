# SkillSwap — Peer-to-Peer Skill Exchange Platform

> **Teach what you know. Learn what you need. Zero tuition fees.**

---

## 1. Problem Statement

Students and working professionals constantly want to pick up new skills—for example, someone may want to learn **Python** while already knowing **UI/UX / Figma**, or want **React** while being strong in **Video Editing** or **SQL**.

In real life, three major roadblocks get in the way:
1. **Expensive Courses:** Paying for separate courses and subscriptions adds up fast, even when peers nearby already know those skills.
2. **Privacy Risks:** Sharing personal phone numbers in WhatsApp groups or public threads invites spam and unwanted outreach.
3. **Fragmented Sessions:** Even after finding a partner, video links, timers, and notes stay scattered across different apps.

---

## 2. Live Deployment (Vercel)

- **Live Link:** https://pdc15-skillswap.vercel.app *(replace with your final deployed URL)*

---

## 3. Solution

**SkillSwap** is a full-stack, privacy-first web platform for zero-cost peer-to-peer skill exchange:
- **Zero-Money Barter:** Teach a skill you know and learn one you need in return.
- **Flexible Skill Cards:** Sign up with just your name, email, phone number, and password, then create or delete **Can Teach** and **Want to Learn** cards anytime.
- **Mutual Contact Unlock:** Phone numbers stay **locked** until both users accept the swap request.
- **All-in-One Live Session Room:** Once accepted, partners get a room with an **embedded HD video call (Jitsi)**, **synced countdown timer**, **exchange-hour logging**, and **real-time notes + file sharing**.

---

## 4. Project & Folder Structure

```text
PDC15_SkillSwap/
├── public/
│   ├── index.html       # Single-link multi-view layout, header, footer & ambient background
│   ├── style.css        # Responsive multi-accent UI (Cyan/Violet/Mint), animations & dark/light theme
│   └── app.js           # Client-side routing, auth, skill cards CRUD, matching, timer, notes & Jitsi room
├── uploads/             # Uploaded session notes & study files (served via /uploads)
├── db.js                # SQLite schema & connection (users, skill_cards, swap_requests, session_notes, session_logs)
├── server.js            # Express REST API, JWT auth cookies, Multer uploads & Socket.io signaling/sync
├── package.json         # Scripts and installed dependencies
├── .env                 # Environment variables (PORT, JWT_SECRET, NODE_ENV)
├── .gitignore           # Ignores node_modules, uploads, SQLite db files & .DS_Store
└── README.md            # Project documentation
```
---

## 5. How It Works (Step-by-Step)

1. **Create Account / Login:**
   - Users register with their **name, email, phone number, and password**.
   - Authenticated sessions are managed via JWT stored in an `httpOnly` cookie.
2. **Create & Manage Skill Cards (Dashboard / Profile):**
   - Users add **Can Teach** or **Want to Learn** cards with skill name, proficiency level, and availability/hours.
   - Cards can be added or deleted anytime as goals or schedules change.
3. **Explore & Mutual Matching:**
   - The Explore view ranks peers based on mutual overlap (what you teach matches what they want to learn, and vice versa).
4. **Swap Inquiry & Contact Unlock:**
   - Users send swap inquiries with teach/learn skills, agreed timer minutes, and a message.
   - Phone numbers stay **locked** while pending and unlock for both partners only after **Accept**.
5. **Live Session Room (Video Call + Timer + Notes):**
   - **HD Video Call:** Embedded Jitsi room handles calls without manual TURN configuration.
   - **Synced Timer:** 15 / 30 / 45 / 60-minute countdowns stay synced over Socket.io.
   - **Notes & File Sharing:** Users exchange live notes, links, and uploaded files (`multer`) inside the room.
   - **Complete & Log Hours:** Finishing a session credits exchange hours to both profiles and enables ratings.

---

## 6. Tech Stack & Dependencies

### Core Stack
- **Backend:** Node.js, Express.js
- **Database:** SQLite (`better-sqlite3`)
- **Real-Time Sync:** Socket.io
- **Video Calling:** Embedded Jitsi Meet Room
- **Frontend:** Vanilla HTML5, CSS3 (animated mesh UI, Dark/Light mode), JavaScript (hash routing)
- **Auth & Security:** JWT (`jsonwebtoken`), `bcryptjs`, `cookie-parser`

### Installed Dependencies (`package.json`)
- `bcryptjs` (`^2.4.3`) — password hashing
- `better-sqlite3` (`^11.0.0`) — embedded SQLite database
- `cookie-parser` (`^1.4.6`) — cookie parsing for auth tokens
- `dotenv` (`^16.4.5`) — environment variables
- `express` (`^4.19.2`) — API and static file server
- `jsonwebtoken` (`^9.0.2`) — token signing and verification
- `multer` (`^1.4.5-lts.1`) — file uploads for session notes
- `socket.io` (`^4.7.5`) — real-time room notes, timer sync, and events


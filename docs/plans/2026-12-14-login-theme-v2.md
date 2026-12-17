# Analysis & Plan: เปลี่ยน Theme หน้า Login (`/login`)

## 1. สภาพปัจจุบันของหน้า Login (`file:line`)

1. **หน้าหลัก (`src/pages/LoginPage.tsx:1-204`)**
   - โครงสร้างหลักแบ่ง 2 ฝั่งบนเดสก์ท็อป (`lg:flex`) ภายใน root container `relative flex min-h-screen overflow-hidden` (`src/pages/LoginPage.tsx:54`)
   - **แผงแบรนด์ฝั่งซ้าย (`src/pages/LoginPage.tsx:56-101`)**: ใช้ gradient ม่วง-คราม `bg-gradient-to-br from-indigo-700 via-violet-700 to-fuchsia-700` พร้อมวงกลม blur (`animate-float`) และ grid pattern จางๆ (`:62-69`)
   - **แผงฟอร์มฝั่งขวา (`src/pages/LoginPage.tsx:104-201`)**: ไม่ได้กำหนดพื้นหลังเอง จึงปล่อยให้พื้นหลัง `body` (`#f6f7fb` + radial indigo/purple ใน `src/index.css:10-18`) ทะลุขึ้นมา และวางการ์ดฟอร์ม `bg-white/90 border-white/70 backdrop-blur-xl` (`src/pages/LoginPage.tsx:106`)
   - **ปุ่มเข้าสู่ระบบ (`src/pages/LoginPage.tsx:186-192`)**: ใช้คลาส `.btn-primary` จาก `src/index.css:109-111` ซึ่งล็อก gradient `from-indigo-600 to-violet-600` ไว้ทั่วทั้งแอป — ในหน้า Login ควรใส่คลาส Tailwind ตรงบนปุ่มแทน เพื่อไม่ให้กระทบหน้าอื่น
   - **ช่องกรอกข้อมูลและ Error State**:
     - `#login-email` (`src/pages/LoginPage.tsx:131-151`) และ `#login-password` (`src/pages/LoginPage.tsx:153-184`) ใช้ focus ring สี `indigo-400` / `indigo-100` และ error state สี `rose-500` / `rose-100` ตาม `emailHasError` / `passwordHasError` (`src/pages/LoginPage.tsx:50-51`)
     - Error banner ใช้ `<div role="alert">` (`src/pages/LoginPage.tsx:120-128`)
     - ปุ่มสลับแสดง/ซ่อนรหัสผ่านมี `aria-label` (`src/pages/LoginPage.tsx:175-182`)
     - Redirect ทันทีไป `/` เมื่อมี `currentUser` (`src/pages/LoginPage.tsx:19-21`)

2. **ปุ่มเข้าสู่ระบบด่วน (`src/components/auth/DemoQuickLogin.tsx:1-76`)**
   - ใช้งานเฉพาะใน `src/pages/LoginPage.tsx:6,195-199` เท่านั้น (ไม่มีการ import ที่อื่นใน `src/`)
   - ควบคุมการแสดงผลด้วย `ENABLE_DEMO_AUTH` (`src/config/appConfig.ts:1`)
   - ปัจจุบัน hardcode โทนสีพาสเทลสว่าง (`purple-50`, `indigo-50`, `sky-50`, `emerald-50` ที่ `src/components/auth/DemoQuickLogin.tsx:13-43`) และเส้นคั่น/ข้อความ `border-slate-200`, `text-slate-500` (`:49-52`) จึงต้องปรับให้เข้ากับแต่ละธีมโดยเฉพาะโทนมืด

3. **ความเชื่อมโยงกับระบบและข้อจำกัด Scope**
   - แอปใช้ฟอนต์ `Prompt` / `Sarabun` (`index.html:10`, `tailwind.config.js:6-9`)
   - แถบนำทางหลักในแอป (`src/components/layout/IconRail.tsx:96`) ใช้โทนเข้ม `from-slate-900 via-slate-900 to-indigo-950`
   - ไม่แก้ `src/index.css` หรือไฟล์ auth/backend เพื่อจำกัดผลกระทบเฉพาะหน้า `/login`

4. **เทสต์เดิมที่ต้องผ่านทั้งหมด (`src/components/layout/__tests__/LoginAndShell.test.tsx:45-63, 241-265`)**
   - `screen.getByLabelText(/อีเมล/i)` (`LoginAndShell.test.tsx:50, 255`)
   - `screen.getByLabelText(/^รหัสผ่าน/)` (`LoginAndShell.test.tsx:256, 260`)
   - `screen.getByRole('button', { name: /^เข้าสู่ระบบ$/ })` (`LoginAndShell.test.tsx:257, 263`)
   - ปุ่ม Demo Quick Login: `Admin`, `หัวหน้างาน`, `เจ้าหน้าที่` (`LoginAndShell.test.tsx:51-53`)
   - Error alert `role="alert"` (`LoginAndShell.test.tsx:258`)

---

## 2. แผนการดำเนินงาน — Plan Item `(ให้เลือก)`

- **Plan item**: `เปลี่ยน theme หน้า Login (/login) (ให้เลือก)`
- **Live preview path**: `"/login"`
- **Branch slug**: `option/login-theme-v2/{a,b,c}` (แยกจาก branch เดิม `option/login-new-theme/*` และ `option/login-redesign/*`)
- **ไฟล์ในขอบเขต**:
  - `src/pages/LoginPage.tsx`
  - `src/components/auth/DemoQuickLogin.tsx`

### 3 ตัวเลือก Theme สำหรับ Live Preview (`a`, `b`, `c`)

1. **Option `a` — Midnight Obsidian (Dark Mode คมเข้ม ทันสมัย)**
   - พื้นหลังทั้งหน้าโทนมืด `bg-slate-950` + ambient glow cyan/indigo จางๆ เข้าชุดกับ `IconRail` (`src/components/layout/IconRail.tsx:96`)
   - แผงแบรนด์ซ้าย dark slate gradient + grid บางๆ + ไฮไลต์ gradient `from-cyan-300 to-indigo-300`
   - การ์ดฟอร์ม dark glass (`bg-slate-900/85 border-slate-800 backdrop-blur-xl`), input พื้นเข้ม (`bg-slate-950/70 text-slate-100`, focus ring cyan/indigo), ปุ่ม submit gradient `from-cyan-500 to-indigo-500`
   - Error alert โทน dark rose (`bg-rose-950/70 border-rose-500/40 text-rose-200`) และปรับ `DemoQuickLogin` เป็น dark surface contrast สูง

2. **Option `b` — Emerald Corporate (เขียวมรกต-สเลต เรียบหรู สบายตา)**
   - เปลี่ยนจากม่วงเดิมเป็น **Emerald / Teal + Deep Slate**
   - แผงแบรนด์ซ้าย `from-emerald-900 via-teal-900 to-slate-900` + ไฮไลต์ `from-emerald-300 to-teal-200`
   - พื้นหลังฝั่งฟอร์มสว่างนุ่ม `bg-[#f4f8f6]` + emerald radial glow อ่อนๆ, การ์ดขาวสะอาดขอบ `border-emerald-950/10`, input focus ring `emerald-500`, ปุ่ม submit gradient `from-emerald-600 to-teal-600`
   - ปรับ badge `PRO`, ไอคอนแบรนด์ และ `DemoQuickLogin` ให้เข้าชุดเขียว-สเลต

3. **Option `c` — Warm Sunset Editorial (ครีม-แอมเบอร์-ชาร์โคล อบอุ่นมีเอกลักษณ์)**
   - พื้นหลังฝั่งฟอร์มสีครีมนวล `bg-[#faf6f0]` + ambient glow สี amber อ่อนๆ
   - แผงแบรนด์ซ้ายโทนเข้มอบอุ่น `from-stone-900 via-stone-900 to-amber-950` + ไฮไลต์ `from-amber-300 to-orange-300`
   - การ์ดฟอร์มขาวนวลขอบ `border-stone-200/80` เงาอุ่น, input พื้น `bg-stone-50/80` focus ring `amber-500`, ปุ่ม submit gradient `from-amber-600 to-orange-600`
   - ปรับ `DemoQuickLogin` ให้เข้ากับพื้นครีม-สโตน-แอมเบอร์

---

## 3. Acceptance Check

- แก้ไขเฉพาะ `src/pages/LoginPage.tsx` และ `src/components/auth/DemoQuickLogin.tsx` (ไม่แก้ `src/index.css` หรือระบบ auth)
- คงความอ่านง่าย (contrast) ทั้งข้อความ, placeholder, error alert และปุ่ม Demo Quick Login บน Desktop และ Mobile
- รันผ่านทั้ง 2 คำสั่งในทุก option worktree ก่อนส่ง `ask_user`:
  - `npx vitest run src/components/layout/__tests__/LoginAndShell.test.tsx`
  - `npm run build`
- เสนอ 3 ตัวเลือก (`a`, `b`, `c`) ผ่าน `ask_user` พร้อม `base`, `path: "/login"`, `item: "เปลี่ยน theme หน้า Login (/login) (ให้เลือก)"` และส่งรายงานพร้อม `test_report` artifact กลับมาที่ `planner`

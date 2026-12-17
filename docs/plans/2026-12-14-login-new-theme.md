# Analysis & Plan: เปลี่ยนธีมหน้า Login (`/login`)

## 1. สภาพปัจจุบันของหน้า Login (`file:line`)

1. **หน้าหลัก (`src/pages/LoginPage.tsx:1-204`)**
   - ใช้ layout แบ่ง 2 ฝั่งบนเดสก์ท็อป (`lg:flex`) ภายใน root container `relative flex min-h-screen overflow-hidden` (`src/pages/LoginPage.tsx:54`)
   - ฝั่งซ้าย (`src/pages/LoginPage.tsx:56-101`): แผงแบรนด์ใช้โทนม่วง-คราม `bg-gradient-to-br from-indigo-700 via-violet-700 to-fuchsia-700` พร้อมวงกลม blur (`animate-float`) และ grid pattern จางๆ
   - ฝั่งขวา (`src/pages/LoginPage.tsx:104-201`): ใช้พื้นหลังที่ทะลุจาก `body` (`#f6f7fb` + radial indigo/purple ใน `src/index.css:10-18`) และวางการ์ดฟอร์ม `bg-white/90 border-white/70 backdrop-blur-xl` (`src/pages/LoginPage.tsx:106`)
   - ปุ่ม submit (`src/pages/LoginPage.tsx:186-192`) ใช้คลาส `.btn-primary` จาก `src/index.css:109-111` ซึ่งล็อก gradient สี `indigo-600 -> violet-600`
   - ช่องกรอก `login-email` (`src/pages/LoginPage.tsx:137-149`) และ `login-password` (`src/pages/LoginPage.tsx:162-174`) ใช้ focus ring สี `indigo-400 / indigo-100` และ error state สี `rose-500 / rose-100`
   - Redirect ทันทีเมื่อมี `currentUser` (`src/pages/LoginPage.tsx:19-21`) และแสดง error ใน `<div role="alert">` (`src/pages/LoginPage.tsx:120-128`)

2. **ปุ่ม Demo Quick Login (`src/components/auth/DemoQuickLogin.tsx:1-76`)**
   - ถูกใช้งานเฉพาะใน `src/pages/LoginPage.tsx:6,195-199` เท่านั้น (ไม่มีการ import จากไฟล์อื่นใน `src/`)
   - ควบคุมด้วย `ENABLE_DEMO_AUTH` (`src/config/appConfig.ts:1`)
   - ปัจจุบัน hardcode โทนสีสว่างพาสเทล (`border-purple-200 bg-purple-50`, `indigo`, `sky`, `emerald` ที่ `src/components/auth/DemoQuickLogin.tsx:19-43`) และข้อความ `text-slate-500` (`src/components/auth/DemoQuickLogin.tsx:50`) จึงต้องปรับให้กลมกลืนกับธีมใหม่ในแต่ละตัวเลือกด้วย (โดยเฉพาะโทน Dark Mode)

3. **Global Styling & Scope (`src/index.css:10-18, 109-111`, `tailwind.config.js:6-55`, `index.html:10`)**
   - ฟอนต์หลัก `Prompt` / `Sarabun` (`index.html:10`, `tailwind.config.js:7-8`)
   - แถบนำทางหลักในแอป `IconRail` ใช้โทนเข้ม `from-slate-900 via-slate-900 to-indigo-950` (`src/components/layout/IconRail.tsx:96`)
   - หน้า `/login` ควรกำหนดพื้นหลังและสไตล์ปุ่ม submit ภายใน `LoginPage.tsx` เอง (แทนการแก้ `.btn-primary` หรือ `body` ใน `src/index.css`) เพื่อไม่ให้กระทบหน้าอื่นของระบบ

4. **ข้อกำหนดเทสต์เดิมที่ต้องผ่าน 100% (`src/components/layout/__tests__/LoginAndShell.test.tsx:45-63, 241-265`)**
   - `screen.getByLabelText(/อีเมล/i)` (`LoginAndShell.test.tsx:50, 255`)
   - `screen.getByLabelText(/^รหัสผ่าน/)` (`LoginAndShell.test.tsx:256, 260`)
   - `screen.getByRole('button', { name: /^เข้าสู่ระบบ$/ })` (`LoginAndShell.test.tsx:257, 263`)
   - `screen.getByRole('button', { name: /Admin/i })`, `/หัวหน้างาน/i`, `/เจ้าหน้าที่/i` ต้องมองเห็นและคลิกได้ทันที (`LoginAndShell.test.tsx:51-53`)
   - Error banner ต้องมี `role="alert"` (`LoginAndShell.test.tsx:258`, `LoginPage.tsx:122`)
   - ปุ่มแสดง/ซ่อนรหัสผ่านคง `aria-label` เดิม (`LoginPage.tsx:178`) และคง redirect เมื่อมี `currentUser` (`LoginPage.tsx:19-21`)

---

## 2. แผนงาน — Plan Item `(ให้เลือก)`

- **Plan Item**: `เปลี่ยน theme หน้า Login (/login) (ให้เลือก)`
- **Live preview path**: `"/login"`
- **Branch slug**: `option/login-new-theme/{a,b,c}` (ใช้ slug ใหม่เพื่อไม่ชนกับ branch เก่า `option/login-theme/*` และ `option/login-redesign/*` ที่มีอยู่ใน repo)
- **Files ในขอบเขต**:
  - `src/pages/LoginPage.tsx`
  - `src/components/auth/DemoQuickLogin.tsx`

### 3 ตัวเลือก Theme สำหรับ Live Preview (`a`, `b`, `c`)

1. **Option `a` — Midnight Obsidian (Dark Mode คมเข้ม ทันสมัย)**
   - พื้นหลังทั้งหน้าโทนเข้ม `bg-slate-950` + subtle ambient glow สี cyan/indigo เข้าชุดกับ `IconRail` (`src/components/layout/IconRail.tsx:96`)
   - แผงแบรนด์ด้านซ้ายใช้โทน dark slate gradient + เส้นกริดจางๆ + ข้อความไฮไลต์ gradient `from-cyan-300 to-indigo-300`
   - การ์ดฟอร์มแบบ dark glass (`bg-slate-900/85 border-slate-800 backdrop-blur-xl`), ช่อง input พื้นเข้มตัวอักษรคมชัด (`bg-slate-950/70 text-slate-100`, focus ring cyan/indigo), ปุ่มเข้าสู่ระบบ gradient `from-cyan-500 to-indigo-500` แทน `.btn-primary`
   - ปรับ `DemoQuickLogin` เป็นปุ่มโทนเข้ม contrast สูงอ่านง่าย และ error alert โทน dark rose (`bg-rose-950/70 border-rose-500/40 text-rose-200`)

2. **Option `b` — Emerald Corporate (เขียวมรกต-สเลต เรียบหรู สบายตา)**
   - เปลี่ยนจากโทนม่วงเดิมเป็นโทน **Emerald / Teal + Deep Slate** ดูมืออาชีพและสะอาดตา
   - แผงแบรนด์ด้านซ้าย gradient `from-emerald-900 via-teal-900 to-slate-900` พร้อมไฮไลต์ `from-emerald-300 to-teal-200`
   - พื้นหลังฝั่งฟอร์มโทนสว่างนุ่ม `bg-[#f4f8f6]` + subtle emerald radial glow, การ์ดขาวสะอาดขอบบาง (`border-emerald-950/10`), input focus ring `emerald-500`, ปุ่มเข้าสู่ระบบ gradient `from-emerald-600 to-teal-600` แทน `.btn-primary`
   - ปรับสี badge `PRO`, icon container และ `DemoQuickLogin` ให้เข้าชุดกับโทนเขียว-สเลต

3. **Option `c` — Warm Sunset Editorial (ครีม-แอมเบอร์-ชาร์โคล อบอุ่นมีเอกลักษณ์)**
   - พื้นหลังฝั่งฟอร์มสีครีมนวล `bg-[#faf6f0]` + ambient glow สี amber อ่อนๆ
   - แผงแบรนด์ด้านซ้ายใช้โทนเข้มอบอุ่น `from-stone-900 via-stone-900 to-amber-950` พร้อมไฮไลต์ `from-amber-300 to-orange-300`
   - การ์ดฟอร์มขาวนวลขอบ `border-stone-200/80` เงาอุ่น, ช่อง input พื้น `bg-stone-50/80` focus ring `amber-500`, ปุ่มเข้าสู่ระบบ gradient `from-amber-600 to-orange-600` แทน `.btn-primary`
   - ปรับ `DemoQuickLogin` ให้โทนสีกลมกลืนกับพื้นครีม-แอมเบอร์-สโตน

### ข้อกำหนดร่วม & Acceptance Check
- ไม่แก้ไข global styles ใน `src/index.css` และไม่แก้ไข auth/backend logic (`server/authRoutes.ts`, `src/services/authService.ts`)
- คง contrast และความอ่านง่ายทั้งข้อความปกติ, placeholder, error และปุ่ม Demo Quick Login ทั้ง Desktop และ Mobile
- รันผ่านทั้งสองคำสั่งในทุก option worktree และแนบ `test_report` artifact เมื่อรายงานกลับ:
  - `npx vitest run src/components/layout/__tests__/LoginAndShell.test.tsx`
  - `npm run build`

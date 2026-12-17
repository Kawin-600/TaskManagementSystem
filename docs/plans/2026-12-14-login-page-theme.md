# Analysis & Plan: เปลี่ยน Theme หน้า Login (`/login`)

## 1. สภาพปัจจุบันของหน้า Login (`file:line`)

1. **หน้าหลัก (`src/pages/LoginPage.tsx:1-204`)**:
   - ใช้ layout แบ่ง 2 ฝั่งบนเดสก์ท็อป (`lg:flex`) ภายใน root container `relative flex min-h-screen overflow-hidden` (`LoginPage.tsx:54`)
   - ฝั่งซ้าย (`LoginPage.tsx:56-101`): แผงแบรนด์ใช้โทนม่วง-คราม `bg-gradient-to-br from-indigo-700 via-violet-700 to-fuchsia-700` พร้อมวงกลม blur และ grid pattern จางๆ
   - ฝั่งขวา (`LoginPage.tsx:104-201`): ใช้พื้นหลังที่ทะลุจาก `body` (`#f6f7fb` + radial indigo/purple ใน `src/index.css:10-18`) และวางการ์ดฟอร์ม `bg-white/90 border-white/70 backdrop-blur-xl` (`LoginPage.tsx:106`)
   - ปุ่ม submit (`LoginPage.tsx:186-192`) ใช้คลาส `.btn-primary` จาก `src/index.css:109-111` ซึ่งล็อก gradient สี `indigo-600 -> violet-600`
   - ช่องกรอก `login-email` (`LoginPage.tsx:137-149`) และ `login-password` (`LoginPage.tsx:162-174`) ใช้ focus ring สี `indigo-400 / indigo-100` และ error state สี `rose-500 / rose-100`
2. **ปุ่ม Demo Quick Login (`src/components/auth/DemoQuickLogin.tsx:1-76`)**:
   - ถูกใช้งานเฉพาะใน `src/pages/LoginPage.tsx:6,195` เท่านั้น (ตรวจสอบทั่ว `src/` แล้วไม่มีที่อื่นเรียกใช้)
   - ควบคุมด้วย `ENABLE_DEMO_AUTH` (`src/config/appConfig.ts:1`)
   - ปัจจุบัน hardcode โทนสีสว่างพาสเทล (`border-purple-200 bg-purple-50`, `indigo`, `sky`, `emerald` ที่ `DemoQuickLogin.tsx:19-43`) และข้อความ `text-slate-500` (`DemoQuickLogin.tsx:50`) จึงต้องปรับสีให้กลมกลืนกับ theme ใหม่ในแต่ละตัวเลือกด้วย (โดยเฉพาะโทน Dark)
3. **Global Styling & Scope (`src/index.css:10-18, 109-111`, `tailwind.config.js:6-55`)**:
   - ฟอนต์หลัก `Prompt` / `Sarabun` (`index.html:10`, `tailwind.config.js:7-8`)
   - `LoginPage.tsx` ควรกำหนดพื้นหลังและสไตล์ปุ่ม submit ภายในคอมโพเนนต์เอง แทนการแก้ `src/index.css` เพื่อไม่ให้กระทบหน้าอื่นของระบบ
4. **ข้อกำหนดเทสต์เดิมที่ต้องผ่าน 100% (`src/components/layout/__tests__/LoginAndShell.test.tsx:45-63, 241-265`)**:
   - `screen.getByLabelText(/อีเมล/i)` (`:50, 255`)
   - `screen.getByLabelText(/^รหัสผ่าน/)` (`:256, 260`)
   - `screen.getByRole('button', { name: /^เข้าสู่ระบบ$/ })` (`:257, 263`)
   - `screen.getByRole('button', { name: /Admin/i })`, `/หัวหน้างาน/i`, `/เจ้าหน้าที่/i` ต้องมองเห็นและคลิกได้ทันที (`:51-53`)
   - Error banner ต้องมี `role="alert"` (`:258`, `LoginPage.tsx:122`)
   - ปุ่มแสดง/ซ่อนรหัสผ่านต้องคง `aria-label` เดิม (`LoginPage.tsx:178`) และ redirect เมื่อมี `currentUser` อยู่แล้ว (`LoginPage.tsx:19-21`)

---

## 2. แผนงาน — Plan Item `(ให้เลือก)`

- **Plan Item**: `เปลี่ยน theme หน้า Login (/login) (ให้เลือก)`
- **Live preview path**: `"/login"`
- **Branch slug**: `option/login-theme/{a,b,c}` (แยกจาก branch เก่า `option/login-redesign/*`)
- **Files ในขอบเขต**:
  - `src/pages/LoginPage.tsx`
  - `src/components/auth/DemoQuickLogin.tsx`

### 3 ตัวเลือก Theme สำหรับ Live Preview (`a`, `b`, `c`)

1. **Option `a` — Midnight Obsidian (Dark Mode คมเข้ม ทันสมัย)**:
   - พื้นหลังทั้งหน้าโทนเข้ม `bg-slate-950` + ambient glow สี cyan/indigo จางๆ เข้าคู่กับ `IconRail` (`src/components/layout/IconRail.tsx:96`)
   - แผงแบรนด์ด้านซ้ายใช้โทน dark slate gradient + เส้นขอบเรืองแสงบางๆ และข้อความไฮไลต์ cyan-indigo
   - การ์ดฟอร์มแบบ dark glass (`bg-slate-900/85 border-slate-800 backdrop-blur-xl`), ช่อง input พื้นเข้มตัวอักษรคมชัด (`text-slate-100`, focus ring cyan/indigo), ปุ่มเข้าสู่ระบบ gradient `cyan-500 -> indigo-500`
   - ปรับ `DemoQuickLogin` เป็นปุ่มโทนเข้ม (tinted dark surface + border อ่อนๆ) อ่านง่าย contrast สูง และ error alert โทน dark rose (`bg-rose-950/70 border-rose-500/40 text-rose-200`)

2. **Option `b` — Emerald Corporate (โทนเขียวมรกต-เทาคลีน สบายตา)**:
   - เปลี่ยนจากโทนม่วงเดิมเป็นโทน **Emerald / Teal + Deep Slate** ดูมืออาชีพและสะอาดตา
   - แผงแบรนด์ด้านซ้าย gradient `from-emerald-900 via-teal-900 to-slate-900` พร้อมไฮไลต์ `emerald-300 -> teal-200`
   - พื้นหลังฝั่งฟอร์มโทนสว่างนุ่ม (`bg-[#f4f8f6]` + subtle emerald radial glow), การ์ดขาวสะอาดขอบบาง (`border-emerald-950/10`), input focus ring `emerald-500`, ปุ่มเข้าสู่ระบบ gradient `from-emerald-600 to-teal-600`
   - ปรับสี badge, icon container และ `DemoQuickLogin` ให้เข้าชุดกับโทนเขียว-สเลต

3. **Option `c` — Warm Sunset Editorial (โทนอบอุ่น Cream / Amber / Charcoal)**:
   - โทนสีอบอุ่นแตกต่างจากเว็บองค์กรทั่วไป: พื้นหลังฝั่งฟอร์มสีครีมนวล (`bg-[#faf6f0]`) + ambient glow สี amber อ่อนๆ
   - แผงแบรนด์ด้านซ้ายใช้โทนเข้มอบอุ่น `from-stone-900 via-stone-900 to-amber-950` พร้อมไฮไลต์ `from-amber-300 to-orange-300`
   - การ์ดฟอร์มขาวนวลขอบ `border-stone-200/80` เงาอุ่น, ช่อง input พื้น `bg-stone-50/80` focus ring `amber-500`, ปุ่มเข้าสู่ระบบ gradient `from-amber-600 to-orange-600`
   - ปรับ `DemoQuickLogin` ให้โทนสีกลมกลืนกับพื้นครีม-สโตน

### ข้อกำหนดร่วม & Acceptance Check
- ไม่แก้ไข global styles ใน `src/index.css` และไม่แก้ไข auth/backend logic (`server/authRoutes.ts`, `src/services/authService.ts`)
- คงความอ่านง่าย (contrast ชัดเจนทั้งข้อความปกติ, placeholder, error และปุ่ม Demo Quick Login) ทั้งบน Desktop และ Mobile
- รันผ่านทั้งสองคำสั่งในทุก option worktree:
  - `npx vitest run src/components/layout/__tests__/LoginAndShell.test.tsx`
  - `npm run build`

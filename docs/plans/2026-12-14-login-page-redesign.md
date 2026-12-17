# Analysis & Plan: ปรับโฉมหน้าเข้าสู่ระบบ (Login Page Redesign)

## 1. สภาพปัจจุบันของหน้า Login (`file:line`)

1. **หน้าหลัก** (`src/pages/LoginPage.tsx:1-204`):
   - ใช้ layout แบ่ง 2 ฝั่ง (`lg:flex`): ฝั่งซ้าย `w-[46%]` (`:56-101`) เป็น gradient `indigo-700 -> violet-700 -> fuchsia-700` พร้อมโลโก้ + ข้อความจุดเด่น 3 ข้อ; ฝั่งขวา (`:104-201`) เป็นการ์ดแก้ว (`max-w-md rounded-3xl`) ที่มีโลโก้และชื่อ `TaskFlow PRO` ซ้ำอีกครั้งบนเดสก์ท็อป (`:107-118`)
   - ฟอร์ม (`:130-193`) มีช่อง `login-email` (`:137-149`), `login-password` พร้อมปุ่มแสดง/ซ่อนรหัสผ่าน (`:162-183`), และปุ่ม submit (`:186-192`)
   - **จุดที่ขาด/ควรปรับปรุง**:
     - ยังไม่มีลิงก์ไปยัง `/register` ทั้งที่ `src/App.tsx:138` มี `<Route path="/register" element={<RegisterPage />} />` และ `src/pages/RegisterPage.tsx:250-255` มีลิงก์กลับมา `/login`
     - โลโก้และชื่อแบรนด์แสดงซ้ำทั้งฝั่งซ้ายและในการ์ดฝั่งขวาบนหน้าจอใหญ่
     - ช่อง input ยังไม่มี `autoComplete="email"` / `autoComplete="current-password"` และ `aria-invalid` เมื่อเกิด error
2. **Demo Quick Login** (`src/components/auth/DemoQuickLogin.tsx:1-76`):
   - ควบคุมด้วย `ENABLE_DEMO_AUTH` (`src/config/appConfig.ts:1`, ปัจจุบัน `true`)
   - แสดงปุ่ม 4 บทบาท (`Admin`, `หัวหน้างาน`, `ผู้บริหาร`, `เจ้าหน้าที่`) ต่อท้ายฟอร์มในกรอบเดียวกัน (`:49-74`)
3. **Design Tokens** (`src/index.css:10-18, 109-118`, `tailwind.config.js:6-55`):
   - ฟอนต์ `Prompt` / `Sarabun`, พื้นหลัง `#f6f7fb`, โทนสีหลัก `indigo` / `violet` / `slate-900` (เข้ากับ `IconRail` ที่ `src/components/layout/IconRail.tsx:96`), utility `.btn-primary`, `.surface`, animation `animate-fade-up`, `animate-scale-in`, `animate-float`
4. **ข้อกำหนดเทสต์เดิมที่ต้องผ่าน 100%** (`src/components/layout/__tests__/LoginAndShell.test.tsx:45-63`):
   - `screen.getByLabelText(/อีเมล/i)` ต้องหา input อีเมลเจอ
   - `screen.getByRole('button', { name: /Admin/i })`, `/หัวหน้างาน/i`, `/เจ้าหน้าที่/i` ต้องมองเห็นและคลิกได้ทันทีบน `/login` (ห้ามซ่อนใน accordion ที่ปิดอยู่)
   - หลังล็อกอินนำทางไป `/` และเมื่อมี `currentUser` อยู่แล้ว redirect ไป `/` ทันที (`LoginPage.tsx:19-21`)
   - error แสดงใน element ที่มี `role="alert"` (`LoginPage.tsx:122`)

---

## 2. แผนการดำเนินงาน — Plan Item 1 `(ให้เลือก)`

### Plan Item: `ออกแบบและปรับโฉมหน้า Login (/login) ใหม่ (ให้เลือก)`
- **Path สำหรับ live preview**: `"/login"`
- **Files ในขอบเขต**:
  - `src/pages/LoginPage.tsx`
  - `src/components/auth/DemoQuickLogin.tsx`
  - `src/components/layout/__tests__/LoginAndShell.test.tsx` (หรือเพิ่ม `src/pages/__tests__/LoginPage.test.tsx`)

### 3 ตัวเลือกที่ให้ coder สร้างเป็น live preview (`a`, `b`, `c`)
1. **Option `a` — Minimalist Centered Card (คลีน เรียบหรู โฟกัสที่ฟอร์ม)**:
   - เอาแถบซ้ายสีเข้มออก เปลี่ยนเป็นหน้าจอคอลัมน์เดียวกึ่งกลางบนพื้นหลัง subtle radial gradient + dot/grid pattern บางๆ
   - การ์ดฟอร์มขาวสะอาด (`max-w-[420px]`) ขอบบางเงาละมุน โลโก้เดียวด้านบนไม่ซ้ำซ้อน
   - เพิ่มลิงก์ `"ยังไม่มีบัญชี? สมัครสมาชิก"` ไป `/register` และปรับ `DemoQuickLogin` เป็นแถบคอมแพกต์เรียบร้อยด้านล่างการ์ด (ยังคงปุ่มทั้ง 4 บทบาทคลิกได้ทันที)
2. **Option `b` — Dark Workspace Preview Split (แบ่ง 2 ฝั่ง + พรีวิวบอร์ดงานโทน Dark Slate)**:
   - แบ่ง 2 ฝั่งแบบ Asymmetric (`lg:grid-cols-12`): ฝั่งซ้ายใช้โทน `slate-950` + accent `indigo`/`violet` (เข้าชุดกับ `IconRail` ในแอปจริง) แสดงพรีวิวการ์ดงาน Kanban/Progress จำลองแบบมีมิติแทน bullet list ทั่วไป
   - ฝั่งขวาเป็นพื้นขาวโปร่งแบบ open canvas (ไม่ซ้อนการ์ดในพื้นหลัง และไม่ซ้ำโลโก้บนเดสก์ท็อป) พร้อมฟอร์มที่คมชัด ลิงก์ `/register` และ `DemoQuickLogin` แบบการ์ดเล็กเรียบหรู
3. **Option `c` — Unified Floating Split Frame (กรอบลอย 2 คอลัมน์ในเฟรมเดียว)**:
   - จัดทุกอย่างในกรอบลอยกึ่งกลางขนาดกะทัดรัด (`max-w-4xl rounded-3xl shadow-2xl overflow-hidden`) บนพื้นหลังนุ่มนวล
   - ฝั่งซ้ายในกรอบเป็นแผงแบรนด์กระชับพร้อมการ์ดสถิติ/จุดเด่นแบบ glass เล็กๆ; ฝั่งขวาเป็นฟอร์มเข้าสู่ระบบ ลิงก์ `/register` และ `DemoQuickLogin` แบบกะทัดรัด (mobile ยุบเหลือส่วนฟอร์มสะอาดตา)

### ข้อกำหนดร่วมของทุกตัวเลือก
- คงการทำงาน `login(email, password)`, `loginAsDemoUser(userId)`, `showPassword` toggle, `currentUser` redirect, และ `role="alert"` error banner
- เพิ่ม `autoComplete="email"`, `autoComplete="current-password"`, `aria-invalid={emailHasError}` / `aria-invalid={passwordHasError}`
- เพิ่มลิงก์ `<Link to="/register">` (`สมัครสมาชิก`)
- ตรวจสอบ responsive ทั้งมือถือและเดสก์ท็อป
- ตรวจสอบ `npx vitest run src/components/layout/__tests__/LoginAndShell.test.tsx` และ `npm run build` ผ่านในทุก option worktree

# ปรับปรุงหน้าเข้าสู่ระบบ (Login Page)
ปรับโฉมและประสบการณ์ใช้งานหน้า `/login` ให้สวย ทันสมัย ใช้งานง่ายขึ้นทั้งเดสก์ท็อปและมือถือ พร้อมเชื่อมต่อไปหน้าสมัครสมาชิก

## การวางแผนและหารือทีม
- [x] สำรวจโค้ดหน้า Login, Register, Auth API และชุดทดสอบปัจจุบัน 🟠
  - อ้างอิง `docs/analysis/login-page-improvement.md`
- [x] หารือแนวทางดีไซน์ ข้อจำกัดทางเทคนิค และแผนทดสอบกับ `coder` 🟠
  - ตกลง 3 ตัวเลือกดีไซน์, มาตรฐาน UX/A11y, การลดโลโก้ซ้ำบน desktop/เพิ่ม compact brand header บนมือถือ, และการเตรียม `npm ci` + symlink `node_modules` ใน worktree

## พัฒนาหน้า Login
- [x] ปรับดีไซน์ เลย์เอาต์ และ UX หน้า Login (`/login`) พร้อมเพิ่มลิงก์ไปหน้า `/register` และจัดระเบียบ Demo Quick Login (ให้เลือก)
  - ผู้ใช้เลือก **Option A** (`option/login-page/a`, `b50d133`) และ fast-forward merge เข้า `feature/onboarding-guide` เรียบร้อยแล้ว
  - Option A (`b50d133`): Refined Split-Screen + mini workspace/KPI preview, ไม่ซ้ำโลโก้บน desktop, compact brand header บนมือถือ
  - Option B (`5a4142b`): Minimalist Centered Card เข้าชุดกับ `RegisterPage.tsx`, Demo Quick Login แบบ pill กะทัดรัด
  - Option C (`4f99f4b`): Executive Dark Brand (`slate-950`) คู่ฟอร์มพื้นขาวคมสะอาด + compact dark brand bar บนมือถือ

## ตรวจสอบและทดสอบ
- [x] เพิ่มเทสตรวจลิงก์ `/register`, `autoComplete` และ a11y ใน `LoginAndShell.test.tsx` พร้อมรันชุดทดสอบ (`LoginAndShell.test.tsx` 8/8 ผ่าน; `npm test` รวมพบ pre-existing failures 13 ไฟล์ที่ไม่เกี่ยวข้อง) และ `npm run build` ผ่านเรียบร้อย

## Out of scope
- เพิ่ม API ใหม่ฝั่งเซิร์ฟเวอร์ (เช่น ลืมรหัสผ่าน, OAuth/SSO)
- แก้ไขโครงสร้างหน้า `/register` (ยกเว้นลิงก์เชื่อมจาก `/login` ไป `/register`)

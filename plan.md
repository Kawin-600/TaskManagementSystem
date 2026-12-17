# เปลี่ยน Theme หน้าเข้าสู่ระบบ (Login Page Theme)
ปรับเปลี่ยนโทนสีและธีมของหน้า `/login` โดยเสนอ 3 ตัวเลือก live preview ให้ผู้ใช้เลือก โดยไม่กระทบหน้าอื่นหรือระบบ Auth เดิม

## หน้าเข้าสู่ระบบ (Login Theme)
- [~] เปลี่ยน theme หน้า Login (/login) (ให้เลือก)
  - เสนอ 3 ตัวเลือก live preview บน `/login`: (A) Midnight Obsidian (Dark Mode), (B) Emerald Corporate (เขียวมรกต-สเลต), (C) Warm Sunset Editorial (ครีม-แอมเบอร์-ชาร์โคล)
  - ปรับธีมใน `src/pages/LoginPage.tsx` และ `src/components/auth/DemoQuickLogin.tsx` ให้เข้าชุดกัน โดยคง auth flow และเทสต์ `LoginAndShell.test.tsx` ผ่านทั้งหมด

## Out of scope
- แก้ไข global theme ของหน้าอื่นในแอป (`src/index.css`, `AppShell`, `RegisterPage`)
- แก้ไขระบบ auth ฝั่งเซิร์ฟเวอร์ (`server/authRoutes.ts`, `src/services/authService.ts`)

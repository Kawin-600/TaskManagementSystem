# API ของ TaskFlow ก่อนปรับ UI

ใช้ Git `6913075` วันที่ 17 ธันวาคม 2026 เป็นฐาน ก่อนเริ่มปรับดีไซน์ใน `6452246` ตรวจจากโค้ดของระบบเดิม การใช้งานบริการภายนอกจริงขึ้นกับการตั้งค่าของแต่ละเครื่อง

## โปรเจกต์และงาน

[ตัวเรียก API](../src/services/mongoRepository.ts) ส่ง `POST /api/workspace/:method` ด้วย JSON `{ "args": [...] }` ไปยัง [Express](../server/index.ts) ที่ส่งต่อให้ [ตัวจัดการคำขอ](../server/workspaceRpc.ts) และ [คิวของพื้นที่ทำงาน](../server/workspaceQueue.ts) ผลสำเร็จอยู่ใน `result` ข้อผิดพลาดอยู่ใน `error`

คิวใช้ [LocalStorageRepository](../src/services/workspaceRepository.ts) ประมวลผลข้อมูลชั่วคราวในหน่วยความจำของเซิร์ฟเวอร์ แล้ว [MongoWorkspaceStore](../server/mongoWorkspaceStore.ts) บันทึกลง MongoDB ในชุดข้อมูล `users`, `projects`, `tasks` และ `milestones` หน้าเว็บเรียก `GET /api/workspace-version` เพื่อตรวจว่ามีการเปลี่ยนแปลงหรือไม่

| เมธอดใน `/api/workspace/` | ข้อมูลใน `args` |
|---|---|
| `loadAll` | `[]` |
| `createProject` | `[input]` โดยรับ `name`, `description`, `color`, `supervisorId`, `memberIds` |
| `updateProject` | `[projectId, patch]` โดยเลือกส่งเฉพาะฟิลด์ที่แก้จากห้าฟิลด์ข้างต้น |
| `updateProjectMembers`, `deleteProject`, `importProjects` | จัดการสมาชิก ลบโปรเจกต์ และนำเข้าข้อมูลตามลำดับ |

รุ่นเดิมมี `completedSince` บันทึกวันที่ทุกงานเสร็จครบ ส่วน `copyFrom` และ `archived` เพิ่มใน `a600f50` รุ่น UI v5.2 การตรวจครั้งนี้คืนรูปแบบโปรเจกต์และเมธอดสร้างกับแก้ไขตาม `6913075` โดยไม่ย้ายหรือล้างข้อมูลเก่าในฐานข้อมูล

## การเชื่อมต่ออื่นในรุ่นเดิม

| เส้นทาง | ระบบที่เชื่อมและหน้าที่ |
|---|---|
| `/api/auth/login`, `/api/auth/register`, `/api/auth/invites/verify`, `/api/admin/invites` | บัญชีผู้ใช้ รหัสเชิญ และอีเมลเชิญ |
| `/api/onedrive-import` | ดาวน์โหลดตารางจาก OneDrive หรือ Google Sheets เป็นไฟล์ Excel สำหรับนำเข้า |
| `/api/draft-editor`, `/api/draft-editor/checklist` | งานร่าง คิวอนุมัติ เช็กลิสต์ และงานจากชีต |
| `/api/task-notifications` และเส้นทางย่อย | แจ้งเตือนและเชื่อมบัญชี Telegram กับ LINE |
| `/api/line/webhook`, `/api/line/groups` | รับเหตุการณ์ LINE และจัดการกลุ่ม |
| `/api/facebook/webhook`, `/api/facebook/settings` | รับเหตุการณ์ Messenger และเชื่อมบัญชี |
| `/api/aimian/*` | เครื่องมือของบอต LINE เมื่อเปิดใช้การเชื่อมต่อ Aimian |
| `/api/task-assistant` | ผู้ช่วยเว็บรุ่นเดิม ปัจจุบันปิดเส้นทางนี้ตามแผนข้อ 16 ปุ่มผู้ช่วยใช้กฎตอบจากงานที่เห็นได้ |

[การเขียนกลับ Google Sheets](../server/webSheetSync.ts) ตรวจงานที่เชื่อมชีตเมื่อเรียก `createTask`, `updateTask`, `submitTask` หรือ `returnTask` ส่วน [การซิงก์รายวัน](../server/dailySheetSync.ts) นำข้อมูลจากชีตกลับเข้าโปรเจกต์ที่เชื่อมไว้

## จุดที่ต่างจากรุ่นเดิมและยังคงไว้

- การลากเพื่อเรียงการ์ด Kanban อย่างเดียวข้ามการเขียนกลับชีต งานรองรับข้อมูลเพิ่มเติม เช่น เช็กลิสต์ ความสัมพันธ์ระหว่างงาน และงานทำซ้ำ
- เช็กลิสต์รองรับการจัดลำดับ ขั้นตอนย่อย และการตั้งเวลาเพิ่มเติม
- การเข้าสู่ระบบใช้ข้อความแจ้งข้อผิดพลาดเดียวกันเมื่ออีเมลหรือรหัสผ่านผิด
- หน้าเว็บยังใช้ผู้ช่วยถามตอบในเครื่อง ไม่มีการเปิดเชื่อมต่อ AI เพิ่มในการตรวจครั้งนี้

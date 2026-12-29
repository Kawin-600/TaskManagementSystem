# DoneTick สำหรับ TaskFlow V2

สาขานี้ใช้ซอร์ส DoneTick ทั้งเว็บและเซิร์ฟเวอร์โดยตรง อ้างอิง TaskFlow รุ่นก่อนจากสาขา `feature/taskflow-smart-plan-renovation` ที่ commit `f5b98a7` ได้ ข้อมูล บัญชี และ API ของสองระบบแยกกัน

## เริ่มใช้งานบนเครื่อง

ติดตั้ง Docker Desktop ที่ใช้ Linux containers แล้วรันที่โฟลเดอร์ราก

```powershell
docker compose up -d --build --wait
docker compose ps
```

เปิด [DoneTick](http://127.0.0.1:3000) แล้วสมัครบัญชีใหม่ ตรวจสอบเซิร์ฟเวอร์ได้ที่ [health](http://127.0.0.1:3000/api/v1/health) หากพอร์ต 3000 ถูกใช้อยู่ กำหนด `DONETICK_PORT` ในไฟล์ `.env` ตามตัวอย่างใน `.env.example` แล้วรัน Compose อีกครั้ง

- `docker compose stop` หยุดระบบชั่วคราว และ `docker compose start` เปิดใหม่
- `docker compose logs --tail 100 app` ดูบันทึกการทำงาน เก็บบันทึกนี้เป็นส่วนตัวเพราะอาจมีลิงก์รีเซ็ตรหัสผ่าน
- ก่อนสำรองข้อมูลให้หยุดแอปแล้วสำรองทั้งสาม Volume ของโครงการ `taskflow-v2` ได้แก่ `database` (SQLite), `uploads` (ไฟล์แนบ) และ `config` (selfhosted.yaml พร้อม JWT Secret ที่สร้างครั้งแรก) หลีกเลี่ยงการใช้ `down -v` กับข้อมูลที่ต้องเก็บ
- การเชื่อมต่ออีเมล บริการแจ้งเตือน และผู้ให้บริการภายนอกต้องใช้ค่าตั้งค่าของผู้ใช้งานเอง รายละเอียดอยู่ใน [ตัวอย่างการตั้งค่า](backend/config/selfhosted.yaml.example)

## ซอร์สและการประกอบ

- [donetick/donetick ที่ 887454e](https://github.com/donetick/donetick/tree/887454e7f62cc14e4df93b008578352cd42cebf8) อยู่ใน `backend/`
- [donetick/frontend ที่ dc71fd1](https://github.com/donetick/frontend/tree/dc71fd16e575425d64fbb934211bf82a77f8c9fe) อยู่ใน `frontend/` รวมซอร์ส iOS และ Android
- Dockerfile ที่รากประกอบเว็บแบบ self-hosted แล้วฝังผลลัพธ์ไว้ใน Go binary ใช้ API ที่ origin เดียวกัน เปิดการจัดเก็บไฟล์แนบในเครื่องตั้งแต่การสร้าง config ครั้งแรก และจำกัดการเชื่อมต่อที่ loopback
- ใช้ Compose ที่รากสำหรับเว็บ ชุดนี้ไม่ได้สร้างไฟล์ติดตั้งมือถือ

คงลิขสิทธิ์และใบอนุญาตของทั้งสองโครงการไว้ ดู [AGPL-3.0](LICENSE.md) และไฟล์ LICENSE.md ในแต่ละคลัง

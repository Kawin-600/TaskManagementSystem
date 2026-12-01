# TaskManagementSystem

แอป React / TypeScript ใช้เซิร์ฟเวอร์ Node.js และ MongoDB เก็บข้อมูล workspace กลาง

## เริ่มด้วย Docker

ติดตั้ง Docker Desktop แล้วรันจากโฟลเดอร์โปรเจกต์:

```sh
docker compose up --build -d
```

เปิด http://localhost:3000 และเชื่อม MongoDB Compass ด้วย `mongodb://localhost:27018` เลือกฐานข้อมูล `taskflow` และ collection `workspace` ข้อมูลอยู่ใน Docker volume `mongo_data` จึงยังอยู่เมื่อหยุดหรือสร้าง container ใหม่ ใช้ `docker compose down` เพื่อหยุด และ `docker compose logs -f app` เพื่อดู log อย่าใช้ `docker compose down -v` หากต้องการเก็บข้อมูลไว้

## พัฒนาในเครื่อง

ใช้ Node.js 22 และ MongoDB ที่ทำงานอยู่บนเครื่อง จากนั้นรัน `npm install` และ `npm run dev` เปิด http://localhost:3000 ตั้งค่า `MONGODB_URI` และ `MONGODB_DB` ผ่าน environment หรือ `.env.local` ได้ ค่าเริ่มต้นคือ `mongodb://127.0.0.1:27017` และ `taskflow` รัน `npm run build` และ `npm test` เพื่อตรวจสอบ

ข้อมูลเดิมที่เก็บใน localStorage ของเบราว์เซอร์จะไม่ถูกย้ายโดยอัตโนมัติ ฐานข้อมูลใหม่จะเริ่มด้วยข้อมูลตัวอย่าง แอปยังใช้ระบบเข้าสู่ระบบและสิทธิ์ฝั่งเบราว์เซอร์แบบเดิม รวมถึงรหัสผ่านตัวอย่าง จึงเหมาะสำหรับทดลองในเครื่องเท่านั้น ไม่ควรเปิดให้ผู้อื่นหรืออินเทอร์เน็ตเข้าถึง MongoDB หรือแอปก่อนพัฒนาระบบยืนยันตัวตนและสิทธิ์ฝั่งเซิร์ฟเวอร์ MongoDB Compass เป็นโปรแกรมจัดการฐานข้อมูล ไม่ใช่เซิร์ฟเวอร์ฐานข้อมูล

การจัดเก็บปัจจุบันใช้เอกสาร workspace เดียวและจัดลำดับการเขียนภายในเซิร์ฟเวอร์หนึ่ง instance ไม่รองรับการรันหลาย instance พร้อมกัน และอยู่ภายใต้ขนาดเอกสารสูงสุดของ MongoDB

### LINE QR ผ่าน Docker

Compose เริ่ม `line-callback` และ Cloudflare Quick Tunnel พร้อมแอป หลังเริ่มแล้วเปิดไฟล์ `.line-tunnel-status/LINE-URL.txt` เพื่อดู Callback URL ล่าสุด หรือตรวจด้วย `docker compose logs line-tunnel` จากนั้นลงทะเบียน URL ใน LINE Login channel และตั้ง `LINE_LOGIN_CALLBACK_URL` ใน `.env.local` ให้ตรงกัน แล้วรัน `docker compose up -d --no-deps app` เพื่อโหลดค่าล่าสุด Tunnel ส่งต่อเฉพาะ callback ไปยังแอป ไฟล์แสดงค่าที่พบล่าสุด หากเครื่องหรือ Docker ปิดกะทันหันไฟล์อาจยังแสดง URL เก่า จึงต้องตรวจว่า container กำลังทำงานด้วย `docker compose ps`

Quick Tunnel เป็น URL ชั่วคราวและอาจเปลี่ยนเมื่อ container เริ่มใหม่ ต้องตรวจ log และอัปเดตทั้งสองที่หาก URL เปลี่ยน แอปและ tunnel จะทำงานต่อเมื่อ Docker Desktop ทำงาน แต่คอมพิวเตอร์ต้องเปิดอยู่ หากต้องการ URL ถาวรต้องตั้ง tunnel แบบ named พร้อมโดเมนและจัดการความปลอดภัยเพิ่มเติม

## การเชื่อมต่อเพิ่มเติม

กำหนด `DEEPSEEK_API_KEY` ใน `.env.local` สำหรับการพัฒนา หรือใน environment ของ Docker Compose สำหรับผู้ช่วย DeepSeek การเชื่อม LINE และการแจ้งเตือนเดิมเป็นฟีเจอร์ทดลองเฉพาะเครื่อง และต้องตั้งค่า channel และ callback แยกตามสภาพแวดล้อม


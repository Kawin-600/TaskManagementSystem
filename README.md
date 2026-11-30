# TaskManagementSystem

## ทดลองแจ้งเตือน LINE แยกตามผู้รับ

ฟีเจอร์นี้ใช้ LINE Login เพื่อเชื่อมบัญชี และใช้ Messaging API ส่งข้อความ ไม่ต้องตั้ง webhook สำหรับขั้นตอนนี้ ต้องใช้ LINE Login channel และ Messaging API channel ที่อยู่ใต้ provider เดียวกัน และเชื่อม LINE OA กับ LINE Login channel ใน LINE Developers Console (Linked bot) เพื่อให้แสดงตัวเลือกเพิ่มเพื่อน ผู้ใช้ต้องเพิ่ม LINE OA เป็นเพื่อนจึงจะรับข้อความได้

ตั้งค่า Callback URL ในแท็บ LINE Login ให้ตรงกับค่าด้านล่างทุกตัวอักษร แล้วสร้างหรือเพิ่มค่าใน `.env.local` โดยใช้ข้อมูลของตนเอง:

```env
LINE_LOGIN_CHANNEL_ID=your_login_channel_id
LINE_LOGIN_CHANNEL_SECRET=your_login_channel_secret
LINE_CHANNEL_ACCESS_TOKEN=your_messaging_api_channel_access_token
LINE_LOGIN_CALLBACK_URL=http://localhost:5173/api/task-notifications/line/callback
```

เริ่ม `npm run dev` ใหม่ เปิด `http://localhost:5173` แล้วไปที่ตั้งค่าบัญชีและการแจ้งเตือน กดเชื่อมต่อ LINE เข้าสู่ระบบและเพิ่ม LINE OA เป็นเพื่อน จากนั้นกดส่งข้อความทดสอบ หาก channel อยู่ในสถานะ Developing ต้องเพิ่มผู้ทดสอบใน LINE Developers Console ก่อน การส่ง push ใช้โควตาข้อความของ LINE OA

นี่เป็นการทดลองบนเครื่อง local เท่านั้น: ข้อมูลผู้ใช้และ workspace ของแอปอยู่ในเบราว์เซอร์ การเชื่อม LINE ผูกกับ workspace ของเบราว์เซอร์นั้น และ endpoint เปิดเฉพาะ localhost ผู้ใช้หลายคนบนคนละเครื่องยังไม่ใช้ workspace ร่วมกัน ระบบบัญชีปัจจุบันตรวจสอบฝั่งเบราว์เซอร์ จึงยังไม่เหมาะกับข้อมูลจริงหรือการเปิดให้บริการหลายผู้ใช้ การใช้งานจริงต้องมี backend ที่ตรวจสอบตัวตนและสิทธิ์ รวมถึงฐานข้อมูลกลาง ไม่ควรเปิด Vite dev/preview ออกอินเทอร์เน็ต

### ทดลองเชื่อม LINE ด้วย QR บนมือถือ

ต้องมี HTTPS callback ที่มือถือเข้าถึงได้ สำหรับทดลองสามารถใช้ Cloudflare Quick Tunnel โดยเปิด `node server/lineCallbackProxy.mjs` และ `cloudflared tunnel --url http://127.0.0.1:4178` แยกจาก Vite proxy นี้เปิดเฉพาะ GET callback ไม่ส่งต่อหน้าแอป นำ HTTPS URL ที่ tunnel แสดงมาต่อท้ายด้วย `/api/task-notifications/line/callback` แล้วใส่เป็น `LINE_LOGIN_CALLBACK_URL` ใน `.env.local` และลงทะเบียน URL เดียวกันใน LINE Login channel จากนั้นเริ่ม Vite ใหม่และกดสแกน QR Code ในหน้าตั้งค่า URL ชั่วคราวเปลี่ยนได้เมื่อเริ่ม tunnel ใหม่ และต้องเปิด proxy, tunnel และ Vite ค้างไว้ระหว่างทดลอง QR ใช้ได้ 10 นาที

## ผู้ช่วยงาน DeepSeek

สร้างไฟล์ `.env.local` ในโฟลเดอร์โปรเจค และตั้งค่า `DEEPSEEK_API_KEY=your_api_key` จากนั้นเริ่มเซิร์ฟเวอร์ใหม่ด้วย `npm run dev` คีย์จะถูกใช้ฝั่งเซิร์ฟเวอร์เท่านั้น ไม่ต้องใส่ในโค้ดหรือส่งให้ผู้อื่น หากยังไม่ได้ตั้งค่าหรือเรียก API ไม่สำเร็จ ผู้ช่วยจะใช้คำตอบจากกฎในแอปแทน

ผู้ช่วยส่งคำถามและข้อมูลสรุปของงานที่มองเห็นได้สูงสุด 60 งานไปยัง DeepSeek เพื่อสร้างคำตอบ โดยปัจจุบัน endpoint นี้ทำงานกับ Vite dev/preview บนเครื่อง local; การนำไปใช้งานบนโฮสต์จริงต้องจัดเตรียม backend แยกต่างหาก

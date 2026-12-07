# Space Theater — Exhibition Controller

Windows application (Electron + HTML/CSS/JS) for controlling the **Space Theater** projection experience with a built-in Star Wars-style Hyperspace Warp effect, Arduino Uno R3 + FSR406 console trigger, on-screen Sci-Fi HUD status, and Mobile/Tablet Web Remote.

## การติดตั้งและเริ่มต้นใช้งาน (PC)

1. ติดตั้ง Dependencies (ทำครั้งแรกครั้งเดียว):
   ```powershell
   npm install
   ```
2. เปิดโปรแกรม:
   ```powershell
   npm start
   ```
3. ในหน้าต่าง **Control Panel**:
   - เลือกไฟล์วิดีโอ **Idle Loop** (ฉากอวกาศเหนือโลก) และ **Main Mission** (วิดีทัศน์หลัก)
   - เลือกจอโปรเจคเตอร์ **Epson EB-L210SF** และเปิดโหมด **Fullscreen**
   - ปรับตำแหน่ง **HUD สถานะปุ่ม** ที่กึ่งกลางล่างจอฉาย (ปรับ `Bottom Offset` ได้ตามระดับคอนโซลจริง)
   - สแกน **QR Code** หรือเปิด URL ในวง Wi-Fi เดียวกันเพื่อควบคุมผ่านมือถือ/แท็บเล็ต

## การต่อวงจร Arduino Uno R3 + FSR406

1. เปิดไฟล์ `arduino/space_theater_fsr.ino` ด้วย Arduino IDE แล้วอัปโหลดลงบอร์ด **Arduino Uno R3**
2. ต่อวงจรแบบ Voltage Divider:
   ```text
   5V ────[ FSR406 ]────┬──── A0
                        │
                    [ 10kΩ ]
                        │
                       GND
   ```
3. เสียบสาย USB เข้ากับ PC แล้วเลือก **COM Port** ในหน้า Control Panel (ปรับค่า `Threshold` และ `Hold Time` ได้ทันทีโดยไม่ต้องแก้โค้ด Arduino)

## คีย์ลัดสำรอง (บนหน้าต่าง Projector)

- `Spacebar` — เริ่มภารกิจ (เมื่ออยู่ในสถานะ `IDLE`)
- `R` — รีเซ็ตกลับหน้า `IDLE` ทันที

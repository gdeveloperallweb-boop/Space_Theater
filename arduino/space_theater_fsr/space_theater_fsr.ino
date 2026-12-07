/*
 * Space Theater — Arduino Uno R3 + FSR406 Force Sensor
 *
 * Wiring (Voltage Divider):
 *   5V  ----[ FSR406 ]----+---- A0 (Analog Input)
 *                         |
 *                      [ 10k Ohm Resistor ]
 *                         |
 *                        GND
 *
 * Note:
 *   - No external console LED is required; status is displayed on the projector HUD.
 *   - Built-in LED (Pin 13) is used only for technician diagnostics inside the console.
 */

const int FSR_PIN = A0;
const int LED_PIN = LED_BUILTIN;
const bool INVERT_SIGNAL = true; // true สำหรับวงจร Pull-up (ยังไม่กดอ่านได้ 1023)

const unsigned long SAMPLE_INTERVAL_MS = 40;
unsigned long lastSampleMs = 0;

bool isIdleState = true;
String serialBuffer = "";

int readSmoothedFsr() {
  long sum = 0;
  for (int i = 0; i < 4; i++) {
    sum += analogRead(FSR_PIN);
    delayMicroseconds(200);
  }
  return (int)(sum / 4);
}

void handleIncomingCommand(const String& cmd) {
  if (cmd == "STATE:IDLE") {
    isIdleState = true;
  } else if (cmd.startsWith("STATE:")) {
    isIdleState = false;
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, HIGH);
}

void loop() {
  // Read incoming state commands from Electron app
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n') {
      serialBuffer.trim();
      if (serialBuffer.length() > 0) {
        handleIncomingCommand(serialBuffer);
      }
      serialBuffer = "";
    } else if (c != '\r') {
      serialBuffer += c;
    }
  }

  // Diagnostic LED_BUILTIN: blink slowly when IDLE, solid ON when mission active
  if (isIdleState) {
    digitalWrite(LED_PIN, (millis() / 700) % 2 == 0 ? HIGH : LOW);
  } else {
    digitalWrite(LED_PIN, HIGH);
  }

  // Send FSR reading at fixed interval
  unsigned long now = millis();
  if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs = now;
    int fsrVal = readSmoothedFsr();
    if (INVERT_SIGNAL) {
      fsrVal = 1023 - fsrVal;
    }
    Serial.print("FSR:");
    Serial.println(fsrVal);
  }
}

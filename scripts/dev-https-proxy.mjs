/**
 * HTTPS entry for a phone on the same Wi-Fi.
 * 127.0.0.1 is the computer itself, so a phone cannot open it.
 * This proxy serves https://<lan-ip>:8443 and forwards:
 *   the app            -> http://127.0.0.1:5174
 *   Auth emulator      -> http://127.0.0.1:9099
 *   Functions emulator -> http://127.0.0.1:5001
 * The phone accepts the certificate warning once. After that the page is a
 * secure context and the browser allows the microphone.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 8443;
const PASSPHRASE = "voice-iot-dev";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const certDir = path.join(root, ".run", "certs");
const pfxPath = path.join(certDir, "dev-https.pfx");
const markerPath = path.join(certDir, "dev-https.ips");

function lanIps() {
  const ips = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      const [first, second] = entry.address.split(".").map(Number);
      const lan = first === 10
        || (first === 192 && second === 168)
        || (first === 172 && second >= 16 && second <= 31);
      if (lan) ips.push(entry.address);
    }
  }
  return ips;
}

function ensureCertificate(ips) {
  fs.mkdirSync(certDir, { recursive: true });
  const wanted = ["127.0.0.1", ...ips].join(",");
  if (fs.existsSync(pfxPath) && fs.existsSync(markerPath) && fs.readFileSync(markerPath, "utf8") === wanted) {
    return;
  }
  const san = ["DNS=localhost", "IPAddress=127.0.0.1", ...ips.map((ip) => `IPAddress=${ip}`)].join("&");
  const scriptPath = path.join(certDir, "create-cert.ps1");
  const script = `
$cert = New-SelfSignedCertificate -Subject "CN=VoiceIoTWaiterDev" -CertStoreLocation Cert:\\CurrentUser\\My -KeyAlgorithm RSA -KeyLength 2048 -KeyExportPolicy Exportable -NotAfter (Get-Date).AddYears(2) -TextExtension @("2.5.29.17={text}${san}")
$pwd = ConvertTo-SecureString -String "${PASSPHRASE}" -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath "${pfxPath.replace(/\\/g, "\\\\")}" -Password $pwd | Out-Null
`;
  fs.writeFileSync(scriptPath, script, "utf8");
  execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath], { stdio: "inherit" });
  fs.writeFileSync(markerPath, wanted, "utf8");
}

function targetFor(requestUrl) {
  const url = requestUrl || "/";
  const pathOnly = url.split("?")[0];
  if (pathOnly.startsWith("/identitytoolkit.googleapis.com") || pathOnly.startsWith("/securetoken.googleapis.com")) {
    return { port: 9099, path: url };
  }
  if (pathOnly.includes("google.firestore.v1.Firestore")) {
    return { port: 8080, path: url };
  }
  if (pathOnly === "/__/functions" || pathOnly.startsWith("/__/functions/")) {
    const stripped = url.replace(/^\/__\/functions/, "") || "/";
    return { port: 5001, path: stripped.startsWith("/") ? stripped : `/${stripped}` };
  }
  return { port: 5174, path: url };
}

function forwardRequest(req, res) {
  const target = targetFor(req.url);
  const headers = { ...req.headers, host: `127.0.0.1:${target.port}` };
  const proxy = http.request({
    hostname: "127.0.0.1",
    port: target.port,
    path: target.path,
    method: req.method,
    headers,
  }, (upstream) => {
    res.writeHead(upstream.statusCode || 502, upstream.headers);
    upstream.pipe(res);
  });
  proxy.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end("Local HTTPS proxy could not reach the app.");
  });
  req.pipe(proxy);
}

function forwardUpgrade(req, socket, head) {
  const target = targetFor(req.url);
  const upstream = net.connect(target.port, "127.0.0.1", () => {
    const headers = { ...req.headers, host: `127.0.0.1:${target.port}` };
    const lines = Object.entries(headers).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : value ?? ""}`);
    upstream.write(`${req.method} ${target.path} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    socket.pipe(upstream);
    upstream.pipe(socket);
  });
  const closeBoth = () => {
    socket.destroy();
    upstream.destroy();
  };
  upstream.on("error", closeBoth);
  socket.on("error", closeBoth);
}

const ips = lanIps();
ensureCertificate(ips);
const server = https.createServer({
  pfx: fs.readFileSync(pfxPath),
  passphrase: PASSPHRASE,
}, forwardRequest);
server.on("upgrade", forwardUpgrade);
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Phone HTTPS proxy listening on port ${PORT}`);
  for (const ip of ips) console.log(`Phone URL: https://${ip}:${PORT}/`);
  console.log(`This PC:   https://127.0.0.1:${PORT}/`);
});

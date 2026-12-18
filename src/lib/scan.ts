import "server-only";
import net from "node:net";
import { env } from "./env";

export type ScanResult = { status: "CLEAN" | "INFECTED" | "SKIPPED" | "FAILED"; detail?: string };

/** Streams the bytes to clamd (INSTREAM). Uploads that are infected, or that can't be scanned, are refused. */
export async function scanBytes(bytes: Buffer): Promise<ScanResult> {
  if (env.MALWARE_SCAN === "off") return { status: "SKIPPED", detail: "Scanning disabled (development)" };
  return new Promise((resolve) => {
    const sock = net.createConnection({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT });
    let out = "";
    const done = (r: ScanResult) => { sock.destroy(); resolve(r); };
    sock.setTimeout(60_000, () => done({ status: "FAILED", detail: "Scanner timed out" }));
    sock.on("error", (e) => done({ status: "FAILED", detail: e.message }));
    sock.on("data", (d) => (out += d.toString()));
    sock.on("end", () => {
      if (/OK\s*\0?$/.test(out)) done({ status: "CLEAN" });
      else if (/FOUND/.test(out)) done({ status: "INFECTED", detail: out.replace(/^stream:\s*/, "").replace(/\0/g, "").trim() });
      else done({ status: "FAILED", detail: out.trim() || "No answer from scanner" });
    });
    sock.on("connect", () => {
      sock.write("zINSTREAM\0");
      for (let i = 0; i < bytes.length; i += 64 * 1024) {
        const chunk = bytes.subarray(i, i + 64 * 1024);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length);
        sock.write(len);
        sock.write(chunk);
      }
      sock.write(Buffer.alloc(4)); // zero-length chunk ends the stream
    });
  });
}

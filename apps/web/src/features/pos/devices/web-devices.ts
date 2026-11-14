'use client';

/**
 * Minimal WebUSB / Web Serial surface the register uses (Chromium only, ADR-027). Kept local so the
 * rest of the app does not depend on experimental DOM typings.
 */
type UsbEndpoint = { endpointNumber: number; direction: 'in' | 'out'; type: 'bulk' | 'interrupt' | 'isochronous' };
type UsbInterface = { interfaceNumber: number; alternate: { interfaceClass: number; endpoints: UsbEndpoint[] } };
export type UsbDevice = {
  productName?: string;
  opened: boolean;
  configuration: { interfaces: UsbInterface[] } | null;
  open(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  transferOut(endpoint: number, data: BufferSource): Promise<unknown>;
};
type Usb = { requestDevice(o: { filters: { classCode?: number }[] }): Promise<UsbDevice>; getDevices(): Promise<UsbDevice[]> };
export type SerialPort = {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(o: { baudRate: number }): Promise<void>;
  getInfo(): { usbVendorId?: number; usbProductId?: number };
};
type Serial = { requestPort(o?: object): Promise<SerialPort>; getPorts(): Promise<SerialPort[]> };

export const usb = (): Usb | null => (typeof navigator !== 'undefined' && 'usb' in navigator ? (navigator as unknown as { usb: Usb }).usb : null);
export const serial = (): Serial | null => (typeof navigator !== 'undefined' && 'serial' in navigator ? (navigator as unknown as { serial: Serial }).serial : null);

// ── USB printer ──
let usbDev: UsbDevice | null = null;
let usbOut: number | null = null;
async function usbReady(): Promise<UsbDevice | null> {
  const u = usb();
  if (!u) return null;
  usbDev = usbDev ?? (await u.getDevices())[0] ?? null;
  if (!usbDev) return null;
  if (!usbDev.opened) await usbDev.open();
  if (!usbDev.configuration) await usbDev.selectConfiguration(1);
  if (usbOut === null) {
    const iface = usbDev.configuration!.interfaces.find((i) => i.alternate.endpoints.some((e) => e.direction === 'out' && e.type === 'bulk'));
    if (!iface) throw new Error('Perangkat USB ini bukan printer');
    await usbDev.claimInterface(iface.interfaceNumber);
    usbOut = iface.alternate.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk')!.endpointNumber;
  }
  return usbDev;
}
export async function usbConnect(): Promise<string> {
  const u = usb();
  if (!u) throw new Error('Browser ini tidak mendukung WebUSB — pakai Chrome atau Edge');
  usbDev = await u.requestDevice({ filters: [{ classCode: 7 }] });
  usbOut = null;
  await usbReady();
  return usbDev.productName ?? 'Printer USB';
}
export async function usbPaired(): Promise<boolean> {
  const u = usb();
  return !!u && (await u.getDevices()).length > 0;
}
export async function usbWrite(bytes: Uint8Array): Promise<void> {
  const d = await usbReady();
  if (!d || usbOut === null) throw new Error('Printer USB belum dihubungkan');
  await d.transferOut(usbOut, new Uint8Array(bytes));
}

// ── Serial ports (printer, scale) ──
const opened = new WeakSet<SerialPort>();
export async function serialPort(kind: 'printer' | 'scale', baudRate: number, ask: boolean): Promise<SerialPort | null> {
  const s = serial();
  if (!s) {
    if (ask) throw new Error('Browser ini tidak mendukung Web Serial — pakai Chrome atau Edge');
    return null;
  }
  const key = `vantor.pos.serial.${kind}`;
  let port: SerialPort | null = null;
  const ports = await s.getPorts();
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(key);
  } catch {
    /* storage blocked */
  }
  if (!ask) port = ports.find((p) => JSON.stringify(p.getInfo()) === saved) ?? (ports.length === 1 ? ports[0]! : null);
  if (ask) {
    port = await s.requestPort();
    try {
      localStorage.setItem(key, JSON.stringify(port.getInfo()));
    } catch {
      /* storage blocked */
    }
  }
  if (port && !opened.has(port)) {
    await port.open({ baudRate });
    opened.add(port);
  }
  return port;
}
export async function serialWrite(port: SerialPort, bytes: Uint8Array): Promise<void> {
  const w = port.writable?.getWriter();
  if (!w) throw new Error('Port serial tidak bisa ditulis');
  try {
    await w.write(bytes);
  } finally {
    w.releaseLock();
  }
}

package com.highwayrush.http;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Minimal RFC 6455 WebSocket connection (server side): text frames, ping/pong, close.
 * One instance per connected browser. send() is thread-safe.
 */
public final class WebSocket {
    private static final String GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final int MAX_MESSAGE = 256 * 1024;

    public interface Listener {
        void onOpen(WebSocket ws);
        void onText(WebSocket ws, String text);
        void onClose(WebSocket ws);
    }

    private final Socket socket;
    private final InputStream in;
    private final OutputStream out;
    private final AtomicBoolean closed = new AtomicBoolean();
    private volatile Object attachment;
    private final String remote;

    WebSocket(Socket socket, InputStream in, OutputStream out) {
        this.socket = socket;
        this.in = in;
        this.out = out;
        this.remote = String.valueOf(socket.getRemoteSocketAddress());
    }

    static String acceptKey(String key) throws Exception {
        MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
        byte[] h = sha1.digest((key.trim() + GUID).getBytes(StandardCharsets.US_ASCII));
        return Base64.getEncoder().encodeToString(h);
    }

    public Object attachment() { return attachment; }
    public void attach(Object o) { attachment = o; }
    public String remote() { return remote; }
    public boolean isOpen() { return !closed.get(); }

    /** Blocks reading frames until the connection closes. */
    void run(Listener l) {
        try {
            socket.setSoTimeout(45_000);
            l.onOpen(this);
            ByteArrayOutputStream msg = new ByteArrayOutputStream();
            int msgOp = -1;
            while (!closed.get()) {
                int b0 = read();
                int b1 = read();
                boolean fin = (b0 & 0x80) != 0;
                int op = b0 & 0x0F;
                boolean masked = (b1 & 0x80) != 0;
                long len = b1 & 0x7F;
                if (len == 126) len = ((long) read() << 8) | read();
                else if (len == 127) {
                    len = 0;
                    for (int k = 0; k < 8; k++) len = (len << 8) | read();
                }
                if (len > MAX_MESSAGE) { close(1009); break; }
                byte[] mask = new byte[4];
                if (masked) readFully(mask);
                byte[] payload = new byte[(int) len];
                readFully(payload);
                if (masked) for (int k = 0; k < payload.length; k++) payload[k] ^= mask[k & 3];

                switch (op) {
                    case 0x0: // continuation
                        if (msgOp < 0) { close(1002); return; }
                        msg.write(payload);
                        if (msg.size() > MAX_MESSAGE) { close(1009); return; }
                        if (fin) {
                            if (msgOp == 0x1) l.onText(this, msg.toString(StandardCharsets.UTF_8));
                            msg.reset();
                            msgOp = -1;
                        }
                        break;
                    case 0x1: // text
                    case 0x2: // binary (ignored, but keeps framing correct)
                        if (fin) {
                            if (op == 0x1) l.onText(this, new String(payload, StandardCharsets.UTF_8));
                        } else {
                            msgOp = op;
                            msg.reset();
                            msg.write(payload);
                        }
                        break;
                    case 0x8: // close
                        sendFrame(0x8, payload.length >= 2 ? new byte[]{payload[0], payload[1]} : new byte[0]);
                        closed.set(true);
                        break;
                    case 0x9: // ping
                        sendFrame(0xA, payload);
                        break;
                    case 0xA: // pong
                        break;
                    default:
                        close(1002);
                }
            }
        } catch (IOException e) {
            // client went away or timed out
        } finally {
            closed.set(true);
            try { socket.close(); } catch (IOException ignored) {}
            l.onClose(this);
        }
    }

    public void send(String text) {
        if (closed.get()) return;
        try {
            sendFrame(0x1, text.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            closed.set(true);
            try { socket.close(); } catch (IOException ignored) {}
        }
    }

    public void close(int code) {
        if (closed.getAndSet(true)) return;
        try {
            sendFrameUnchecked(0x8, new byte[]{(byte) (code >> 8), (byte) code});
        } catch (IOException ignored) {}
        try { socket.close(); } catch (IOException ignored) {}
    }

    private void sendFrame(int op, byte[] data) throws IOException {
        if (closed.get() && op != 0x8) return;
        sendFrameUnchecked(op, data);
    }

    private void sendFrameUnchecked(int op, byte[] data) throws IOException {
        synchronized (out) {
            int n = data.length;
            out.write(0x80 | op);
            if (n < 126) out.write(n);
            else if (n < 65536) { out.write(126); out.write(n >> 8); out.write(n); }
            else {
                out.write(127);
                for (int k = 7; k >= 0; k--) out.write((int) ((long) n >> (8 * k)));
            }
            out.write(data);
            out.flush();
        }
    }

    private int read() throws IOException {
        int b = in.read();
        if (b < 0) throw new EOFException();
        return b;
    }

    private void readFully(byte[] buf) throws IOException {
        int off = 0;
        while (off < buf.length) {
            int r = in.read(buf, off, buf.length - off);
            if (r < 0) throw new EOFException();
            off += r;
        }
    }
}

package com.agy.gateway;

import android.content.Context;
import android.util.Log;

import com.agy.log.CrashRecorder;
import com.agy.log.LogRingBuffer;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Lightweight embedded HTTP Server listening strictly on 127.0.0.1:45158.
 * Zero external dependencies; exposes the Android System Gateway to the Linux/agent layer.
 */
public final class SystemGatewayServer {

    private static final String TAG = "SystemGateway";
    public static final int DEFAULT_PORT = 45160;

    private final Context context;
    private final String authCapability;
    private int port;
    private final GatewayDispatcher dispatcher;
    private final LogRingBuffer logBuffer;
    private final java.util.Set<Socket> clients = java.util.Collections.newSetFromMap(new java.util.concurrent.ConcurrentHashMap<Socket,Boolean>());
    private final java.util.concurrent.ThreadPoolExecutor executor = new java.util.concurrent.ThreadPoolExecutor(4,4,0L,java.util.concurrent.TimeUnit.MILLISECONDS,new java.util.concurrent.ArrayBlockingQueue<Runnable>(16));

    private volatile boolean running = false;
    private ServerSocket serverSocket;
    private Thread acceptThread;

    public SystemGatewayServer(Context context, LogRingBuffer logBuffer) {
        this(context, logBuffer, DEFAULT_PORT);
    }

    public SystemGatewayServer(Context context, LogRingBuffer logBuffer, int port) {
        this.context = context;
        try { authCapability = com.agy.BuildConfig.PUBLIC_RELEASE ? GatewayAuth.loadOrCreate(context.getFilesDir()) : null; }
        catch (IOException e) { throw new IllegalStateException("Cannot secure public gateway", e); }
        this.port = port;
        this.logBuffer = logBuffer;
        this.dispatcher = new GatewayDispatcher(context, logBuffer);
    }

    public synchronized void start() {
        if (running) return;
        running = true;

        acceptThread = new Thread(() -> {
            try {
                try {
                    serverSocket = new ServerSocket();
                    serverSocket.setReuseAddress(true);
                    serverSocket.bind(new java.net.InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 50);
                } catch (IOException e) {
                    Log.w(TAG, "Port " + port + " in use, trying fallback " + (port + 2));
                    port = port + 2;
                    serverSocket = new ServerSocket();
                    serverSocket.setReuseAddress(true);
                    serverSocket.bind(new java.net.InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 50);
                }
                Log.i(TAG, "System Gateway listening on http://127.0.0.1:" + port + "/gateway");
                try {
                    File pFile = new File(context.getFilesDir(), "logs/gateway.port");
                    if (pFile.getParentFile() != null) pFile.getParentFile().mkdirs();
                    com.agy.util.AtomicFileWriter.writeText(pFile, String.valueOf(port) + "\n");
                } catch (Throwable ignored) {}

                while (running && !serverSocket.isClosed()) {
                    try {
                        Socket client = serverSocket.accept();
                        client.setSoTimeout(3000);
                        clients.add(client);
                        try { executor.execute(() -> { try { handleClient(client); } finally { clients.remove(client); } }); }
                        catch (java.util.concurrent.RejectedExecutionException full) { clients.remove(client); client.close(); }
                    } catch (Exception e) {
                        if (!running) break;
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "Gateway server bind failed on port " + port + ": " + e.getMessage());
            }
        }, "AgyGatewayServer");
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    public synchronized void stop() {
        running = false;
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (Exception ignored) {}
        }
        if (acceptThread != null) {
            acceptThread.interrupt();
        }
        dispatcher.releaseResources();
        executor.shutdownNow();
        for (Socket client : clients) { try { client.close(); } catch (IOException ignored) {} }
        clients.clear();
        Log.i(TAG, "System Gateway stopped.");
    }

    private void handleClient(Socket client) {
        try (Socket sock = client;
             java.io.InputStream in = sock.getInputStream();
             OutputStream out = sock.getOutputStream()) {

            GatewayRequestReader request = new GatewayRequestReader(in);
            request.readHead();
            String method=request.method, path=request.path, authorization=request.authorization, origin=request.origin;
            boolean duplicateAuth=request.duplicateAuthorization;
            if (com.agy.BuildConfig.PUBLIC_RELEASE && (duplicateAuth || !GatewayAuth.authorized(authCapability,authorization,origin,com.agy.BuildConfig.PORT))) {
                byte[] denied="{\"ok\":false,\"error\":\"unauthorized\"}".getBytes(StandardCharsets.UTF_8);
                out.write(("HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: "+denied.length+"\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                out.write(denied);out.flush();return;
            }

            JSONObject responseJson = new JSONObject();
            if (path.startsWith("/gateway/status")) {
                responseJson.put("ok", true);
                responseJson.put("status", "online");
                responseJson.put("port", port);
            } else if (path.startsWith("/gateway/logs")) {
                responseJson.put("ok", true);
                responseJson.put("logs", LogRingBuffer.toJsonArray(logBuffer.getRecent(50)));
            } else if (path.startsWith("/gateway/commands")) {
                responseJson.put("ok", true);
                responseJson.put("commands", com.agy.log.CommandHistory.toJsonArray(dispatcher.getCommandHistory().getRecent(20)));
            } else if (path.startsWith("/gateway/crash")) {
                JSONObject crash = CrashRecorder.getLatestCrash();
                responseJson.put("ok", true);
                responseJson.put("crash", crash != null ? crash : JSONObject.NULL);
            } else if ("POST".equals(method) && path.startsWith("/gateway")) {
                String bodyStr = request.readBody();

                JSONObject req = !bodyStr.isEmpty() ? new JSONObject(bodyStr) : new JSONObject();
                String cmd = req.optString("command", "");
                JSONObject payload = req.optJSONObject("payload");
                responseJson = dispatcher.dispatch(cmd, payload);
            } else {
                responseJson.put("ok", false);
                responseJson.put("error", "not found");
            }

            byte[] bytes = responseJson.toString().getBytes(StandardCharsets.UTF_8);
            String header = "HTTP/1.1 200 OK\r\n"
                    + "Content-Type: application/json; charset=utf-8\r\n"
                    + "Content-Length: " + bytes.length + "\r\n"
                    + "Connection: close\r\n\r\n";
            out.write(header.getBytes(StandardCharsets.UTF_8));
            out.write(bytes);
            out.flush();
        } catch (Exception e) {
            // Parser errors may embed request bodies. Never log caller payloads.
            Log.d(TAG, "Client rejected: " + e.getClass().getSimpleName());
        }
    }

}

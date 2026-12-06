package android.net;

public class ProxyInfo {
    private final String host;
    private final int port;
    private final Uri pacFileUrl;
    private final String[] exclusionList;

    public ProxyInfo(String host, int port) {
        this(host, port, null, new String[0]);
    }

    public ProxyInfo(String host, int port, Uri pacFileUrl, String[] exclusionList) {
        this.host = host;
        this.port = port;
        this.pacFileUrl = pacFileUrl;
        this.exclusionList = exclusionList != null ? exclusionList : new String[0];
    }

    public String getHost() {
        return host;
    }

    public int getPort() {
        return port;
    }

    public Uri getPacFileUrl() {
        return pacFileUrl;
    }

    public String[] getExclusionList() {
        return exclusionList;
    }
}

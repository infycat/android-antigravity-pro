package android.net;

import java.net.InetAddress;
import java.util.Collections;
import java.util.List;

public class LinkProperties {
    private final ProxyInfo httpProxy;
    private final List<InetAddress> dnsServers;

    public LinkProperties() {
        this(null, Collections.<InetAddress>emptyList());
    }

    public LinkProperties(ProxyInfo httpProxy, List<InetAddress> dnsServers) {
        this.httpProxy = httpProxy;
        this.dnsServers = dnsServers != null ? dnsServers : Collections.<InetAddress>emptyList();
    }

    public ProxyInfo getHttpProxy() {
        return httpProxy;
    }

    public List<InetAddress> getDnsServers() {
        return dnsServers;
    }
}

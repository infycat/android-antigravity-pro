package android.net;

public class ConnectivityManager {
    private Network activeNetwork;
    private Network[] allNetworks = new Network[0];
    private LinkProperties linkProperties;
    private NetworkCapabilities networkCapabilities;
    private ProxyInfo defaultProxy;

    public void setActiveState(
            Network active,
            LinkProperties lp,
            NetworkCapabilities caps,
            ProxyInfo defaultProxy) {
        this.activeNetwork = active;
        this.allNetworks = active != null ? new Network[] { active } : new Network[0];
        this.linkProperties = lp;
        this.networkCapabilities = caps;
        this.defaultProxy = defaultProxy;
    }

    public Network getActiveNetwork() {
        return activeNetwork;
    }

    public Network[] getAllNetworks() {
        return allNetworks;
    }

    public LinkProperties getLinkProperties(Network network) {
        return linkProperties;
    }

    public NetworkCapabilities getNetworkCapabilities(Network network) {
        return networkCapabilities;
    }

    public ProxyInfo getDefaultProxy() {
        return defaultProxy;
    }

    public void registerDefaultNetworkCallback(NetworkCallback cb) {
    }

    public void unregisterNetworkCallback(NetworkCallback cb) {
    }

    public static class NetworkCallback {
        public void onAvailable(Network network) {
        }

        public void onLost(Network network) {
        }

        public void onLinkPropertiesChanged(Network network, LinkProperties linkProperties) {
        }

        public void onCapabilitiesChanged(Network network, NetworkCapabilities networkCapabilities) {
        }
    }
}

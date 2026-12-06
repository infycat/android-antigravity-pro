package android.os;

public class PowerManager {
    public static final int PARTIAL_WAKE_LOCK = 1;

    public static class WakeLock {
        private boolean held = false;
        private boolean refCounted = true;
        private int count = 0;

        public void setReferenceCounted(boolean value) {
            this.refCounted = value;
        }

        public void acquire() {
            if (refCounted) {
                count++;
                held = true;
            } else {
                held = true;
            }
        }

        public void acquire(long timeout) {
            acquire();
        }

        public void release() {
            if (refCounted) {
                if (count > 0) {
                    count--;
                }
                held = count > 0;
            } else {
                held = false;
            }
        }

        public boolean isHeld() {
            return held;
        }
    }

    public WakeLock newWakeLock(int levelAndFlags, String tag) {
        return new WakeLock();
    }
}

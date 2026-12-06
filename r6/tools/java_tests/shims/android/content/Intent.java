package android.content;

public class Intent {
    public int flags; public android.net.Uri stream; public ClipData clip; public String action; public Intent target;
    public static final String ACTION_CHOOSER="android.intent.action.CHOOSER";
    public static final String EXTRA_INTENT="android.intent.extra.INTENT";
    public static final String EXTRA_STREAM="android.intent.extra.STREAM";
    public static final int FLAG_GRANT_READ_URI_PERMISSION=1;
    public static final String ACTION_SEND = "android.intent.action.SEND";
    public static final String EXTRA_SUBJECT = "android.intent.extra.SUBJECT";
    public static final String EXTRA_TEXT = "android.intent.extra.TEXT";
    public static final int FLAG_ACTIVITY_NEW_TASK = 0x10000000;
    public static final int FLAG_ACTIVITY_REORDER_TO_FRONT = 0x00020000;
    public static final int FLAG_ACTIVITY_SINGLE_TOP = 0x20000000;

    public Intent() {}
    public Intent(String action) {this.action=action;}
    public Intent(Context packageContext, Class<?> cls) {}
    public Intent setType(String type) { return this; }
    public Intent putExtra(String name, String value) { return this; }
    public Intent addFlags(int flags) { this.flags |= flags; return this; }
    public Intent putExtra(String name, android.net.Uri value) { stream=value;return this; }
    public void setClipData(ClipData value) {clip=value;}
    public static Intent createChooser(Intent target, CharSequence title) { Intent chooser=new Intent(ACTION_CHOOSER);chooser.target=target;chooser.clip=target.clip;chooser.flags=target.flags & FLAG_GRANT_READ_URI_PERMISSION;return chooser; }
}

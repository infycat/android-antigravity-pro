package android.app;
import android.content.Context;
import android.content.DialogInterface;
public class AlertDialog {
 public static Builder lastShown;
 public void dismiss(){}
 public static class Builder {
  public CharSequence message;
  public android.view.View view;
  private final Context context;
  public DialogInterface.OnClickListener positive,negative,neutral;
  public Builder(Context context){this.context=context;} public Builder(Context context,int theme){this.context=context;}
  public Context getContext(){return context;}
  public Builder setView(android.view.View value){view=value;return this;}
  public Builder setTitle(CharSequence title){return this;}
  public Builder setMessage(CharSequence text){message=text;return this;}
  public Builder setPositiveButton(CharSequence text,DialogInterface.OnClickListener listener){positive=listener;return this;}
  public Builder setNegativeButton(CharSequence text,DialogInterface.OnClickListener listener){negative=listener;return this;}
  public Builder setNeutralButton(CharSequence text,DialogInterface.OnClickListener listener){neutral=listener;return this;}
  public AlertDialog show(){lastShown=this;return new AlertDialog();}
 }
}

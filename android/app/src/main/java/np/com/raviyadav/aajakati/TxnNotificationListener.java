package np.com.raviyadav.aajakati;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
public class TxnNotificationListener extends NotificationListenerService {
  @Override public void onNotificationPosted(StatusBarNotification sbn){
    try{
      if(sbn.getPackageName().equals(getPackageName())) return;
      Bundle ex=sbn.getNotification().extras;
      String title=ex.getString(Notification.EXTRA_TITLE,"");
      CharSequence text=ex.getCharSequence(Notification.EXTRA_BIG_TEXT);
      if(text==null) text=ex.getCharSequence(Notification.EXTRA_TEXT);
      String body=(title+" "+(text==null?"":text.toString())).trim();
      String low=body.toLowerCase();
      if(!(low.contains("rs")||low.contains("npr")||low.contains("debited")||low.contains("credited")||low.contains("payment")||low.contains("esewa")||low.contains("khalti"))) return;
      SharedPreferences p=getSharedPreferences("txn",MODE_PRIVATE);
      String old=p.getString("pending","");
      p.edit().putString("pending",(old.isEmpty()?"":old+"\n---\n")+body).apply();
    }catch(Exception ignored){}
  }
}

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
      String pkg=sbn.getPackageName().toLowerCase();
      if(pkg.contains("whatsapp")||pkg.contains("viber")||pkg.contains("facebook")||pkg.contains("instagram")||pkg.contains("telegram")||pkg.contains("tiktok")||pkg.contains("youtube")) return;
      boolean amt=low.matches("(?s).*(rs\\.?|npr)\\s*[0-9][0-9,]*.*")||low.matches("(?s).*[0-9][0-9,]*\\s*(rs|npr).*");
      boolean act=low.matches("(?s).*(debited|credited|paid|payment|received|deposited|withdrawn|transferred|esewa|khalti|fonepay).*");
      if(!(amt&&act)) return;
      SharedPreferences p=getSharedPreferences("txn",MODE_PRIVATE);
      String old=p.getString("pending","");
      p.edit().putString("pending",(old.isEmpty()?"":old+"\n---\n")+body).apply();
    }catch(Exception ignored){}
  }
}

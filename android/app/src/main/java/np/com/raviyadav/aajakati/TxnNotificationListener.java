package np.com.raviyadav.aajakati;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.UUID;
public class TxnNotificationListener extends NotificationListenerService {
  @Override public void onNotificationPosted(StatusBarNotification sbn){
    try{
      if(sbn.getPackageName().equals(getPackageName())) return;
      Bundle ex=sbn.getNotification().extras;
      String title=ex.getString(Notification.EXTRA_TITLE,"");
      CharSequence text=ex.getCharSequence(Notification.EXTRA_BIG_TEXT);
      if(text==null) text=ex.getCharSequence(Notification.EXTRA_TEXT);
      String body=(title+" "+(text==null?"":text.toString())).trim();
      if(body.isEmpty()) return;
      String low=body.toLowerCase();
      String pkg=sbn.getPackageName().toLowerCase();
      if(pkg.contains("whatsapp")||pkg.contains("viber")||pkg.contains("facebook")||pkg.contains("instagram")||pkg.contains("telegram")||pkg.contains("tiktok")||pkg.contains("youtube")||pkg.contains("gmail")||pkg.contains("outlook")||pkg.contains("chrome")) return;
      if(low.matches("(?s).*\\b(otp|verification code|one-time password|promo|discount|flat\\s+\\d+%|sale\\s+up\\s+to)\\b.*")) return;
      boolean amt=low.matches("(?s).*\\b(rs\\.?|npr|inr)\\s*[0-9][0-9,]*.*")||low.matches("(?s).*[0-9][0-9,]*\\s*(rs|npr|inr)\\b.*")||low.contains("₹")||low.contains("रु");
      boolean act=low.matches("(?s).*\\b(debited|credited|paid|payment|received|deposited|withdrawn|transferred|esewa|khalti|fonepay)\\b.*");
      if(!(amt&&act)) return;
      SharedPreferences p=getSharedPreferences("txn",MODE_PRIVATE);
      JSONArray arr;
      try{ arr=new JSONArray(p.getString("pending_json","[]")); }
      catch(Exception e){ arr=new JSONArray(); }
      String legacy=p.getString("pending","");
      if(!legacy.isEmpty()){
        for(String x:legacy.split("\n---\n")){
          String trimmed=x.trim();
          if(!trimmed.isEmpty()) arr.put(new JSONObject().put("id",UUID.randomUUID().toString()).put("body",trimmed));
        }
        p.edit().remove("pending").apply();
      }
      for(int i=0;i<arr.length();i++){
        JSONObject obj=arr.optJSONObject(i);
        if(obj!=null && body.equals(obj.optString("body"))) return;
      }
      arr.put(new JSONObject().put("id",UUID.randomUUID().toString()).put("body",body));
      while(arr.length()>25) arr.remove(0);
      p.edit().putString("pending_json",arr.toString()).apply();
    }catch(Exception ignored){}
  }
}

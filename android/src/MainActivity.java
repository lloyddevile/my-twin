package id.mytwin.launcher;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import java.net.URI;

// All authentication and Push API state stays in the user's browser.
public final class MainActivity extends Activity {
    private EditText host;
    private int dp(int units) {
        return Math.round(units * getResources().getDisplayMetrics().density);
    }

    private TextView label(String text, int size, int color) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setPadding(0, dp(10), 0, dp(10));
        return view;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(0xff19181b);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_VERTICAL);
        int pad = dp(26);
        content.setPadding(pad, pad*2, pad, pad*2);
        content.addView(label("MyTwin", 38, 0xffd7ff4c));
        content.addView(label("Hubungkan ke jaringan privat. Masukkan alamat HTTPS server MyTwin yang kamu kelola.", 17, 0xffffffff));
        content.addView(label("Alamat server", 15, 0xffe5d7ff));
        host = new EditText(this);
        host.setSingleLine(true);
        host.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        host.setText(getPreferences(MODE_PRIVATE).getString("origin",""));
        host.setHint("https://mytwin.example.com");
        host.setContentDescription("Alamat HTTPS server MyTwin");
        host.setBackgroundColor(0xffffffff);
        host.setTextColor(0xff19181b);
        host.setPadding(dp(10),dp(14),dp(10),dp(14));
        content.addView(host);
        Button go = new Button(this);
        go.setText("Buka MyTwin");
        go.setAllCaps(false);
        go.setTextSize(18);
        go.setBackgroundColor(0xffd7ff4c);
        go.setOnClickListener(new View.OnClickListener() {
            public void onClick(View view) { launch(); }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1,dp(56));
        lp.setMargins(0,dp(16),0,dp(12));
        content.addView(go,lp);
        content.addView(label("Login dan notifikasi dikelola browser. Hanya alamat server yang disimpan di sini.",14,0xffddd9e3));
        scroll.addView(content);
        setContentView(scroll);
    }

    private void launch() {
        try {
            URI uri = URI.create(host.getText().toString().trim());
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost()==null ||
                uri.getRawUserInfo()!=null || uri.getRawQuery()!=null || uri.getRawFragment()!=null ||
                uri.getPort()>65535 || uri.getPort()==0 ||
                !("".equals(uri.getRawPath()) || "/".equals(uri.getRawPath()))) throw new IllegalArgumentException();
            String origin = "https://" + uri.getRawAuthority();
            Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(origin+"/"));
            open.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(open);
            getPreferences(MODE_PRIVATE).edit().putString("origin",origin).apply();
        } catch (IllegalArgumentException e) {
            host.setError("Gunakan alamat HTTPS tanpa jalur, parameter atau kredensial.");
        } catch (ActivityNotFoundException e) {
            host.setError("Browser belum tersedia.");
        }
    }
}

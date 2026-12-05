const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

const WIDGET_PROVIDER_CLASS = '.widget.SeekerPulseWidgetProvider';

function buildKotlinWidgetProvider(androidPackage) {
  return `package ${androidPackage}.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import ${androidPackage}.R

class SeekerPulseWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val prefs = context.getSharedPreferences("seekerpulse_widget_prefs", Context.MODE_PRIVATE)
        val symbol = prefs.getString("symbol", "SEEKER") ?: "SEEKER"
        val price = prefs.getString("priceUsd", "Open app for live feed") ?: "Open app for live feed"
        val change = prefs.getString("change24hPct", "Live Pulse") ?: "Live Pulse"
        val deepLink = prefs.getString("deepLink", "seekerpulse://") ?: "seekerpulse://"

        for (appWidgetId in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.seeker_pulse_widget)
            views.setTextViewText(R.id.widget_symbol, symbol)
            views.setTextViewText(R.id.widget_price, price)
            views.setTextViewText(R.id.widget_change, change)
            views.setTextViewText(R.id.widget_attribution, "Data by CoinGecko API")

            val launchIntent = Intent(Intent.ACTION_VIEW, Uri.parse(deepLink)).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                appWidgetId,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, pendingIntent)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
`;
}

function buildWidgetBackgroundDrawable() {
  return `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#090C11" />
    <stroke android:width="1dp" android:color="#242D3D" />
    <corners android:radius="16dp" />
</shape>
`;
}

function buildWidgetLayoutXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/widget_root"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@drawable/seeker_pulse_widget_bg"
    android:orientation="vertical"
    android:padding="14dp">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:gravity="center_vertical"
        android:orientation="horizontal">

        <TextView
            android:id="@+id/widget_symbol"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:text="SEEKER"
            android:textColor="#F3F6FA"
            android:textSize="16sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/widget_change"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:text="Live Pulse"
            android:textColor="#14F195"
            android:textSize="13sp"
            android:textStyle="bold" />
    </LinearLayout>

    <TextView
        android:id="@+id/widget_price"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="6dp"
        android:text="Open app for live feed"
        android:textColor="#F3F6FA"
        android:textSize="20sp"
        android:textStyle="bold" />

    <TextView
        android:id="@+id/widget_attribution"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="8dp"
        android:text="Data by CoinGecko API"
        android:textColor="#98A4B8"
        android:textSize="11sp" />
</LinearLayout>
`;
}

function buildWidgetInfoXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:initialLayout="@layout/seeker_pulse_widget"
    android:minWidth="250dp"
    android:minHeight="110dp"
    android:resizeMode="horizontal|vertical"
    android:targetCellWidth="4"
    android:targetCellHeight="2"
    android:updatePeriodMillis="1800000"
    android:widgetCategory="home_screen" />
`;
}

function ensureDirectory(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function withSeekerWidgetFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const androidPackage = modConfig.android?.package || 'com.seekerpulse.app';
      const packagePath = androidPackage.replace(/\./g, '/');
      const androidMainRoot = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
      );

      const widgetDir = path.join(androidMainRoot, 'java', packagePath, 'widget');
      const drawableDir = path.join(androidMainRoot, 'res', 'drawable');
      const layoutDir = path.join(androidMainRoot, 'res', 'layout');
      const xmlDir = path.join(androidMainRoot, 'res', 'xml');

      ensureDirectory(widgetDir);
      ensureDirectory(drawableDir);
      ensureDirectory(layoutDir);
      ensureDirectory(xmlDir);

      fs.writeFileSync(
        path.join(widgetDir, 'SeekerPulseWidgetProvider.kt'),
        buildKotlinWidgetProvider(androidPackage),
        'utf8',
      );
      fs.writeFileSync(
        path.join(drawableDir, 'seeker_pulse_widget_bg.xml'),
        buildWidgetBackgroundDrawable(),
        'utf8',
      );
      fs.writeFileSync(
        path.join(layoutDir, 'seeker_pulse_widget.xml'),
        buildWidgetLayoutXml(),
        'utf8',
      );
      fs.writeFileSync(
        path.join(xmlDir, 'seeker_pulse_widget_info.xml'),
        buildWidgetInfoXml(),
        'utf8',
      );

      return modConfig;
    },
  ]);
}

function withSeekerWidgetManifest(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    if (!manifest.application || manifest.application.length === 0) {
      return modConfig;
    }

    const application = manifest.application[0];
    if (!Array.isArray(application.receiver)) {
      application.receiver = [];
    }

    const alreadyRegistered = application.receiver.some(
      (receiver) => receiver?.$?.['android:name'] === WIDGET_PROVIDER_CLASS,
    );

    if (!alreadyRegistered) {
      application.receiver.push({
        $: {
          'android:name': WIDGET_PROVIDER_CLASS,
          'android:exported': 'true',
          'android:label': 'SeekerPulse Live Widget',
        },
        'intent-filter': [
          {
            action: [
              {
                $: {
                  'android:name': 'android.appwidget.action.APPWIDGET_UPDATE',
                },
              },
            ],
          },
        ],
        'meta-data': [
          {
            $: {
              'android:name': 'android.appwidget.provider',
              'android:resource': '@xml/seeker_pulse_widget_info',
            },
          },
        ],
      });
    }

    return modConfig;
  });
}

function withSeekerWidget(config) {
  let updated = withSeekerWidgetFiles(config);
  updated = withSeekerWidgetManifest(updated);
  return updated;
}

module.exports = withSeekerWidget;

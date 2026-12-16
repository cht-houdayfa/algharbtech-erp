package ma.algharbtech.crew;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CrewTrackerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}

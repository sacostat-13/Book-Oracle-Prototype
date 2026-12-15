package com.thebooksoracle.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Edge to edge: the app keeps clear of the status bar with env(safe-area-inset-*)
        // (.topnav, .mobile-menu, .onboarding-wrap). Same as ServiVecino's vecino app.
        EdgeToEdge.enable(this);
    }
}

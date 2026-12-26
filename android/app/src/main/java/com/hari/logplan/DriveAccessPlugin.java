package com.hari.logplan;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;

/**
 * Access tokens for the app's own hidden folder in Google Drive (scope drive.appdata, nothing else).
 * Once the user has allowed it, Play services hands out a token without showing anything, so sync can run in the background.
 * Google recognises the app by its package name and signing certificate (the Android client in Google Cloud); no id is needed here.
 */
@CapacitorPlugin(name = "DriveAccess")
public class DriveAccessPlugin extends Plugin {

    private static final String SCOPE = "https://www.googleapis.com/auth/drive.appdata";

    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall waiting;
    private String waitingAccount = "";

    @Override
    public void load() {
        consent = getBridge().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), this::onConsent);
    }

    /** With ask and no account: the user picks one first. Without ask nothing is ever shown. */
    @PluginMethod
    public void token(PluginCall call) {
        String account = call.getString("account", "");
        if (account != null && !account.isEmpty()) {
            authorize(call, account);
        } else if (Boolean.TRUE.equals(call.getBoolean("ask", false))) {
            Intent pick = AccountManager.newChooseAccountIntent(null, null, new String[] { "com.google" }, null, null, null, null);
            startActivityForResult(call, pick, "onAccount");
        } else {
            call.reject("Sign in to Google first.", "SIGN_IN");
        }
    }

    @ActivityCallback
    private void onAccount(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        String name = data == null ? null : data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
        if (result.getResultCode() != Activity.RESULT_OK || name == null) {
            call.reject("No Google account was chosen.", "CANCELLED");
            return;
        }
        authorize(call, name);
    }

    private void authorize(PluginCall call, String account) {
        AuthorizationRequest request = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(SCOPE)))
            .setAccount(new Account(account, "com.google"))
            .build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(request)
            .addOnSuccessListener((result) -> {
                if (!result.hasResolution() || result.getPendingIntent() == null) {
                    finish(call, account, result);
                } else if (!Boolean.TRUE.equals(call.getBoolean("ask", false))) {
                    call.reject("Sign in to Google again.", "SIGN_IN");
                } else {
                    if (waiting != null) waiting.reject("Another sign-in was started.", "CANCELLED");
                    waiting = call;
                    waitingAccount = account;
                    consent.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                }
            })
            .addOnFailureListener((e) -> fail(call, e));
    }

    private void onConsent(ActivityResult result) {
        PluginCall call = waiting;
        waiting = null;
        if (call == null) return;
        if (result.getData() == null) {
            call.reject("Google sign-in was closed before it finished.", "CANCELLED");
            return;
        }
        try {
            finish(call, waitingAccount, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(result.getData()));
        } catch (ApiException e) {
            fail(call, e);
        }
    }

    private void finish(PluginCall call, String account, AuthorizationResult result) {
        String token = result.getAccessToken();
        if (token == null || token.isEmpty() || !result.getGrantedScopes().contains(SCOPE)) {
            call.reject("Google did not give access to Drive. Try again and allow it.", "SIGN_IN");
            return;
        }
        call.resolve(new JSObject().put("token", token).put("account", account));
    }

    private void fail(PluginCall call, Exception e) {
        int code = e instanceof ApiException ? ((ApiException) e).getStatusCode() : -1;
        if (code == CommonStatusCodes.CANCELED) {
            call.reject("Google sign-in was closed before it finished.", "CANCELLED");
        } else if (code == CommonStatusCodes.DEVELOPER_ERROR) {
            call.reject(
                "Google does not know this app yet. Check the package name and SHA-1 of the Android client in Google Cloud; a new client can take a while to work.",
                "SETUP"
            );
        } else if (code == CommonStatusCodes.NETWORK_ERROR) {
            call.reject("Could not reach Google. Check your connection.", "OFFLINE");
        } else {
            call.reject("Google sign-in failed" + (code >= 0 ? " (code " + code + ")" : "") + ".", "FAILED");
        }
    }

    /** Drops a token that Drive no longer accepts, so the next one is new. */
    @PluginMethod
    public void forget(PluginCall call) {
        String token = call.getString("token", "");
        if (token == null || token.isEmpty()) {
            call.resolve();
            return;
        }
        Identity.getAuthorizationClient(getActivity())
            .clearToken(ClearTokenRequest.builder().setToken(token).build())
            .addOnCompleteListener((done) -> call.resolve());
    }
}

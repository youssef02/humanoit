using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Diagnostics;

namespace Humanoit;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        var home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Humanoit");
        using var companion = StartCompanion();
        try { Application.Run(new Studio(home)); }
        finally { companion?.StandardInput.Dispose(); }
    }

    private static Process? StartCompanion()
    {
        var root = Path.Combine(AppContext.BaseDirectory, "Companion");
        var start = new ProcessStartInfo(Path.Combine(root, "bin", "node.exe")) {
            WorkingDirectory = root, UseShellExecute = false,
            CreateNoWindow = true, RedirectStandardInput = true
        };
        start.ArgumentList.Add(Path.Combine(root, "desktop", "service.mjs"));
        start.Environment.Remove("NODE_OPTIONS");
        start.Environment.Remove("NODE_PATH");
        try { return Process.Start(start); }
        catch (System.ComponentModel.Win32Exception) { return null; } // Keep offline editing available.
    }
}

internal sealed class Studio : Form
{
    private readonly string home;
    private readonly EditorResources resources;
    private readonly WebView2 editor;
    private bool exiting, checking;

    public Studio(string home)
    {
        this.home = home;
        resources = new EditorResources(home);
        Text = "Humanoit Editor";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Color.FromArgb(28, 26, 24);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(800, 540);
        Size = new Size(1440, 960);
        WindowState = FormWindowState.Maximized;
        editor = AddView(this);
        Shown += Start;
        FormClosing += CheckChanges;
        FormClosed += (_, _) => resources.Stop();
    }

    private static WebView2 AddView(Form form)
    {
        var view = new WebView2 {
            Dock = DockStyle.Fill, DefaultBackgroundColor = form.BackColor, AllowExternalDrop = false
        };
        form.Controls.Add(view);
        return view;
    }

    private async void Start(object? sender, EventArgs e)
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(home, "Profile"));
            await editor.EnsureCoreWebView2Async(env);
            var core = editor.CoreWebView2;
            Configure(core, this);
            core.DownloadStarting += Export;
            core.Navigate(EditorResources.Origin + "/");
            editor.Focus();
        }
        catch (Exception error)
        {
            if (IsDisposed) return;
            var message = error is WebView2RuntimeNotFoundException
                ? "Install Microsoft Edge WebView2 Runtime and reopen Humanoit." : error.Message;
            MessageBox.Show(this, message, "Humanoit could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
            exiting = true;
            Close();
        }
    }

    private static void ExternalLink(string value)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var url) ||
            url.Scheme != Uri.UriSchemeHttps || url.UserInfo.Length != 0) return;
        try { Process.Start(new ProcessStartInfo(url.AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { MessageBox.Show("Could not open " + url.Host, "Humanoit"); }
    }

    private void Configure(CoreWebView2 core, Form window)
    {
        bool main = window == this;
        resources.Attach(core, main);
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsSwipeNavigationEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.DocumentTitleChanged += (_, _) => {
            if (!string.IsNullOrWhiteSpace(core.DocumentTitle)) window.Text = core.DocumentTitle;
        };
        core.NavigationStarting += (_, args) => {
            if (args.Uri.StartsWith(EditorResources.Origin + "/", StringComparison.Ordinal)) return;
            if (!main && (args.Uri == "about:blank" || args.Uri.StartsWith("http://127.0.0.1:5868/connect?"))) return;
            args.Cancel = true;
            if (args.IsUserInitiated) ExternalLink(args.Uri);
        };
        core.NewWindowRequested += Popup;
        core.WindowCloseRequested += (_, _) => window.Close();
    }

    // Keep the license viewer and Companion's explicit pairing flow in
    // separate windows. External HTTPS links use the system browser.
    private async void Popup(object? sender, CoreWebView2NewWindowRequestedEventArgs args)
    {
        args.Handled = true;
        bool pairing = args.Uri == "about:blank";
        if (!pairing && !args.Uri.StartsWith(EditorResources.Origin + "/licenses/"))
        {
            if (args.IsUserInitiated) ExternalLink(args.Uri);
            return;
        }
        using var deferred = args.GetDeferral();
        var child = new Form {
            Text = pairing ? "Humanoit Companion" : "Licenses and credits",
            Icon = Icon, BackColor = BackColor, StartPosition = FormStartPosition.CenterParent,
            ClientSize = pairing ? new Size(510, 550) : new Size(880, 730)
        };
        var view = AddView(child);
        try
        {
            child.Show(this);
            await view.EnsureCoreWebView2Async(editor.CoreWebView2.Environment);
            args.NewWindow = view.CoreWebView2;
            Configure(view.CoreWebView2, child);
        }
        catch (Exception) { child.Dispose(); }
    }

    private async void Export(object? sender, CoreWebView2DownloadStartingEventArgs args)
    {
        using var deferred = args.GetDeferral();
        await Task.Yield();
        var filename = Path.GetFileName(args.ResultFilePath);
        using var picker = new SaveFileDialog {
            FileName = filename, DefaultExt = Path.GetExtension(filename), Title = "Export from Humanoit",
            OverwritePrompt = true, RestoreDirectory = true
        };
        args.Handled = true;
        if (picker.ShowDialog(this) == DialogResult.OK) args.ResultFilePath = picker.FileName;
        else args.Cancel = true;
    }

    // Disposing a WebView2 control skips the page's beforeunload prompt.
    // Use the editor's own unsaved-project check for the native Close button.
    private async void CheckChanges(object? sender, FormClosingEventArgs args)
    {
        if (exiting || editor.CoreWebView2 == null) return;
        args.Cancel = true;
        if (checking) return;
        checking = true;
        bool dirty;
        try
        {
            dirty = await editor.ExecuteScriptAsync("!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))")
                .WaitAsync(TimeSpan.FromSeconds(3)) != "false";
        }
        catch (Exception) { dirty = true; }
        checking = false;
        if (dirty && MessageBox.Show(this, "Close Humanoit and discard any unsaved changes?",
            "Humanoit", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
        exiting = true;
        BeginInvoke(Close);
    }
}

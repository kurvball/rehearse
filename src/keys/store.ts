import { RehearseError } from '../errors.ts';
import { ask, firstLine, type Answer } from './tool.ts';

export const KEPT_UNDER = 'rehearse';

export interface KeyStore {
  called: string;
  read(name: string): Promise<string | null>;
  keep(name: string, value: string): Promise<void>;
}

const CREDENTIALS = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class RehearseKeys {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct Credential {
    public int Flags; public int Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
    public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredRead(string target, int type, int flags, out IntPtr found);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredWrite(ref Credential credential, int flags);
  [DllImport("advapi32.dll")]
  static extern void CredFree(IntPtr found);
  public static string Read(string target) {
    IntPtr found;
    if (!CredRead(target, 1, 0, out found)) {
      int why = Marshal.GetLastWin32Error();
      if (why == 1168) return null;
      throw new System.ComponentModel.Win32Exception(why);
    }
    try {
      var c = (Credential)Marshal.PtrToStructure(found, typeof(Credential));
      return Marshal.PtrToStringUni(c.CredentialBlob, c.CredentialBlobSize / 2);
    } finally { CredFree(found); }
  }
  public static void Keep(string target, string value) {
    var bytes = Encoding.Unicode.GetBytes(value);
    var c = new Credential();
    c.Type = 1; c.TargetName = target; c.UserName = "${KEPT_UNDER}"; c.Persist = 2;
    c.CredentialBlobSize = bytes.Length;
    c.CredentialBlob = Marshal.AllocHGlobal(bytes.Length);
    try {
      Marshal.Copy(bytes, 0, c.CredentialBlob, bytes.Length);
      if (!CredWrite(ref c, 0)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    } finally { Marshal.FreeHGlobal(c.CredentialBlob); }
  }
}
'@
`;

const READ_CREDENTIAL = `${CREDENTIALS}
$found = [RehearseKeys]::Read($env:REHEARSE_KEY_TARGET)
if ($null -eq $found) { exit 44 }
[Console]::Out.Write($found)
`;

const KEEP_CREDENTIAL = `${CREDENTIALS}
[RehearseKeys]::Keep($env:REHEARSE_KEY_TARGET, [Console]::In.ReadToEnd())
`;

function unreadable(store: string, tool: string, a: Answer): never {
  throw new RehearseError(
    'key',
    a.missing
      ? `Keys kept on this computer are read from ${store} through \`${tool}\`, which isn't installed here.`
      : `${store} didn't answer through \`${tool}\`: ${firstLine(a.err) || `exit ${a.code}`}.`,
  );
}

const withoutOneNewline = (text: string) => text.replace(/\r?\n$/, '');

const keychain: KeyStore = {
  called: "the Mac's keychain",
  async read(name) {
    const a = await ask('security', ['find-generic-password', '-s', KEPT_UNDER, '-a', name, '-w']);
    if (a.code === 0) return withoutOneNewline(a.out);
    if (a.code === 44) return null;
    return unreadable(this.called, 'security', a);
  },
  async keep(name, value) {
    const a = await ask('security', [
      'add-generic-password',
      '-U',
      '-s',
      KEPT_UNDER,
      '-a',
      name,
      '-l',
      `Rehearse: ${name}`,
      '-w',
      value,
    ]);
    if (a.code !== 0) unreadable(this.called, 'security', a);
  },
};

const secretService: KeyStore = {
  called: 'the Secret Service',
  async read(name) {
    const a = await ask('secret-tool', ['lookup', 'service', KEPT_UNDER, 'account', name]);
    if (a.code === 0) return withoutOneNewline(a.out);
    if (a.code === 1 && !a.err.trim()) return null;
    return unreadable(this.called, 'secret-tool', a);
  },
  async keep(name, value) {
    const a = await ask(
      'secret-tool',
      ['store', `--label=Rehearse: ${name}`, 'service', KEPT_UNDER, 'account', name],
      { input: value },
    );
    if (a.code !== 0) unreadable(this.called, 'secret-tool', a);
  },
};

const powershell = (script: string, name: string, input?: string) =>
  ask(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-OutputFormat',
      'Text',
      '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64'),
    ],
    { ...(input !== undefined && { input }), env: { REHEARSE_KEY_TARGET: `${KEPT_UNDER}:${name}` } },
  );

const credentialManager: KeyStore = {
  called: 'Credential Manager',
  async read(name) {
    const a = await powershell(READ_CREDENTIAL, name);
    if (a.code === 0) return a.out;
    if (a.code === 44) return null;
    return unreadable(this.called, 'powershell.exe', a);
  },
  async keep(name, value) {
    const a = await powershell(KEEP_CREDENTIAL, name, value);
    if (a.code !== 0) unreadable(this.called, 'powershell.exe', a);
  },
};

export const storeOf = (platform: NodeJS.Platform = process.platform): KeyStore =>
  platform === 'darwin' ? keychain : platform === 'win32' ? credentialManager : secretService;

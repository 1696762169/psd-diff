import ctypes as c
from ctypes import wintypes as w
from pathlib import Path
import subprocess, uuid, tempfile, shutil, json, sys
U=c.WinDLL('user32',use_last_error=True);K=c.WinDLL('kernel32',use_last_error=True)
U.CreateDesktopW.argtypes=[w.LPCWSTR,w.LPCWSTR,c.c_void_p,w.DWORD,w.DWORD,c.c_void_p];U.CreateDesktopW.restype=w.HANDLE;U.CloseDesktop.argtypes=[w.HANDLE]
class SI(c.Structure):
 _fields_=[('cb',w.DWORD),('lpReserved',w.LPWSTR),('lpDesktop',w.LPWSTR),('lpTitle',w.LPWSTR),('dwX',w.DWORD),('dwY',w.DWORD),('dwXSize',w.DWORD),('dwYSize',w.DWORD),('dwXCountChars',w.DWORD),('dwYCountChars',w.DWORD),('dwFillAttribute',w.DWORD),('dwFlags',w.DWORD),('wShowWindow',w.WORD),('cbReserved2',w.WORD),('lpReserved2',c.c_void_p),('hStdInput',w.HANDLE),('hStdOutput',w.HANDLE),('hStdError',w.HANDLE)]
class PI(c.Structure):_fields_=[('hProcess',w.HANDLE),('hThread',w.HANDLE),('dwProcessId',w.DWORD),('dwThreadId',w.DWORD)]
K.CreateProcessW.argtypes=[w.LPCWSTR,w.LPWSTR,c.c_void_p,c.c_void_p,w.BOOL,w.DWORD,c.c_void_p,w.LPCWSTR,c.POINTER(SI),c.POINTER(PI)];K.CreateProcessW.restype=w.BOOL
K.WaitForSingleObject.argtypes=[w.HANDLE,w.DWORD];K.WaitForSingleObject.restype=w.DWORD
K.TerminateProcess.argtypes=[w.HANDLE,w.UINT];K.GetExitCodeProcess.argtypes=[w.HANDLE,c.POINTER(w.DWORD)];K.CloseHandle.argtypes=[w.HANDLE]
repo=Path(__file__).resolve().parent.parent
exe=r'C:\Software\IDE\Microsoft VS Code\Code.exe'
with tempfile.TemporaryDirectory(prefix='psd-diff-integration-') as tmp:
 base=Path(tmp);fixture=base/'repo';fixture.mkdir()
 def git(*args):
  subprocess.run(['git','-C',str(fixture),*args],check=True,capture_output=True)
 git('init','-b','main')
 shutil.copyfile(repo/'test/fixtures/local/regiment-before.psd',fixture/'sample.psd')
 shutil.copyfile(repo/'test/fixtures/local/ui_resources-before.psd',fixture/'boards.psd')
 git('add','sample.psd','boards.psd');git('-c','user.name=PSD Diff Test','-c','user.email=test@example.invalid','commit','-m','test fixture')
 shutil.copyfile(repo/'test/fixtures/local/regiment-after.psd',fixture/'sample.psd')
 shutil.copyfile(repo/'test/fixtures/local/ui_resources-after.psd',fixture/'boards.psd')
 shutil.copyfile(repo/'test/fixtures/local/common_ui-after.psd',fixture/'refresh-source.bin')
 shutil.copyfile(repo/'test/fixtures/local/regiment-after.psd',fixture/'refresh-back.bin')
 profile=base/'profile';(profile/'User').mkdir(parents=True)
 ext=repo
 if '--package' in sys.argv:
  code=Path(exe).parent/'bin'/'code.cmd'
  r=subprocess.run([str(code),'--user-data-dir',str(profile),'--extensions-dir',str(base/'extensions'),'--install-extension',str(repo/'psd-diff.vsix')],capture_output=True,text=True,timeout=45,creationflags=0x08000000)
  print(r.stdout,r.stderr,flush=True);r.check_returncode()
  ext=next((base/'extensions').glob('szmsz.psd-diff-*'))
 (profile/'User'/'settings.json').write_text(json.dumps({'psdDiff.pythonPath':str(repo/'.venv/Scripts/python.exe'),'workbench.startupEditor':'none','telemetry.telemetryLevel':'off','git.autorefresh':True,'security.workspace.trust.enabled':False}),encoding='utf-8')
 name='PsdDiffTest_'+uuid.uuid4().hex[:10];desk=U.CreateDesktopW(name,None,None,0,0x000F01FF,None)
 if not desk:raise c.WinError(c.get_last_error())
 si=SI();si.cb=c.sizeof(si);si.lpDesktop=name;pi=PI()
 args=[exe,'--user-data-dir',str(profile),'--extensions-dir',str(base/'extensions'),'--extensionDevelopmentPath='+str(ext),'--extensionTestsPath='+str(repo/'test/integration.js'),'--skip-welcome','--skip-release-notes',str(fixture)]
 try:
  if not K.CreateProcessW(exe,c.create_unicode_buffer(subprocess.list2cmdline(args)),None,None,False,0x08000000,None,str(repo),c.byref(si),c.byref(pi)):raise c.WinError(c.get_last_error())
  try:
   if K.WaitForSingleObject(pi.hProcess,240000)==258:K.TerminateProcess(pi.hProcess,1);K.WaitForSingleObject(pi.hProcess,5000)
   code=w.DWORD();K.GetExitCodeProcess(pi.hProcess,c.byref(code));print('VS Code exit:',code.value)
  finally:K.CloseHandle(pi.hThread);K.CloseHandle(pi.hProcess)
 finally:U.CloseDesktop(desk)
 result=fixture/'integration-result.json'
 if result.exists():
  print(result.read_text(encoding='utf-8'))
  assert json.loads(result.read_text(encoding='utf-8'))['ok']
 else:
  print('No integration result')
  for p in profile.rglob('*.log'):
   if 'exthost' in p.name.lower() or p.name=='renderer.log':
    print(p.name,p.read_text(encoding='utf-8',errors='replace')[-3000:])
  raise SystemExit(1)

Option Explicit
Dim folder, shell, fs, mode, cmd, code, runtime
Set shell = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
folder = fs.GetParentFolderName(WScript.ScriptFullName)
mode = "start"
If WScript.Arguments.Count > 1 Then WScript.Quit 2
If WScript.Arguments.Count = 1 Then
  Select Case LCase(WScript.Arguments(0))
    Case "alias"
      mode = "alias"
    Case "verify"
      mode = "inspect"
    Case Else
      WScript.Quit 2
  End Select
End If
shell.CurrentDirectory = folder
runtime = shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs\node.exe"
shell.Environment("PROCESS")("NODE_OPTIONS") = ""
shell.Environment("PROCESS")("NODE_PATH") = ""
shell.Environment("PROCESS")("NODE_USE_ENV_PROXY") = "0"
cmd = Chr(34) & runtime & Chr(34) & " src\runner.mjs " & mode
If mode <> "inspect" Then cmd = cmd & " --silent"
On Error Resume Next
code = shell.Run(cmd, 0, True)
If Err.Number <> 0 Then code = 1
On Error GoTo 0
If mode = "inspect" Then WScript.Quit code
If code = 0 Then WScript.Quit 0
If code <> 2 Then MsgBox ChrW(36866) & ChrW(37197) & ChrW(22120) & ChrW(24050) & ChrW(20572) & ChrW(27490) & ChrW(65292) & ChrW(35831) & ChrW(26816) & ChrW(26597) & ChrW(32) & "Node.js 22.15+ / README.md" & vbCrLf & "Adapter stopped. Check Node.js 22.15+ and README.md.", 48, "DexGraft"
WScript.Quit 2

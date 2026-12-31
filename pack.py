"""打包插件：python3 pack.py。只放进运行要用的文件，生成 huaci-translate.zip"""
import json, os, re, subprocess, sys, zipfile

os.chdir(os.path.dirname(os.path.abspath(__file__)))
version = json.load(open("manifest.json", encoding="utf-8"))["version"]

files = subprocess.run(["git", "ls-files", "-z"], capture_output=True, check=True).stdout.decode("utf-8").split("\0")
files = [f for f in files if f and not re.match(r"\.git|[^/]+\.md$|pack\.py$", f)]
KNOWN = re.compile(r"(icons|math|pdf|dist)/|(manifest|prompt|prompt-table)\.json$|(background|content|online|options|table)\.js$|popup\.js$|(options|popup)\.(html|css)$|LICENSE$")
odd = [f for f in files if not KNOWN.match(f)]
if odd:
    sys.exit(f"没见过的文件，先确认能不能发布：{odd}")

with zipfile.ZipFile("huaci-translate.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        # 都放在一个文件夹里，解压后直接选它；使用说明放在外面，一眼看到
        real = "skin/" + f if f.startswith("icons/") and os.path.exists("skin/" + f) else f  # 本机的图标，不在仓库里
        z.write(real, os.path.basename(f) if f.startswith("dist/") else "huaci-translate/" + f)
print(f"huaci-translate.zip {version}，{len(files)} 个文件")

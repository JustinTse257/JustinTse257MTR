#!/bin/bash
set -e

MC_DIR="$HOME/Library/Application Support/minecraft"
INST_DIR="$MC_DIR/instances/JustinTse257MTR"
mkdir -p "$INST_DIR"

echo "正在下載最新 unsup 自動更新器..."
UNSUP_URL=$(python3 -c "import urllib.request, json; d=json.loads(urllib.request.urlopen('https://api.modrinth.com/v2/project/unsup/version').read()); print(d[0]['files'][0]['url'])")
curl -fsSL "$UNSUP_URL" -o "$INST_DIR/unsup.jar"

cat << 'EOF' > "$INST_DIR/unsup.ini"
version=1
source_format=packwiz
source=https://justintse257.github.io/JustinTse257MTR/pack.toml
preset=minecraft
behavior=auto
EOF

PROFILES="$MC_DIR/launcher_profiles.json"
if [ -f "$PROFILES" ]; then
  cp "$PROFILES" "$PROFILES.bak"
  python3 - "$MC_DIR" "$INST_DIR" "$PROFILES" << 'PY'
import json, os, sys, datetime
mc_dir, inst_dir, prof_path = sys.argv[1:4]
versions_dir = os.path.join(mc_dir, "versions")
fabric_ver = "fabric-loader-0.18.4-1.19.4"
if os.path.isdir(versions_dir):
    cands = sorted([v for v in os.listdir(versions_dir) if "fabric-loader-" in v and v.endswith("-1.19.4")], reverse=True)
    if cands:
        fabric_ver = cands[0]

with open(prof_path, "r", encoding="utf-8") as f:
    data = json.load(f)

now = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z")
data.setdefault("profiles", {})["JustinTse257MTR"] = {
    "name": "JustinTse257MTR",
    "type": "custom",
    "created": now,
    "lastUsed": now,
    "icon": "Rail",
    "lastVersionId": fabric_ver,
    "gameDir": inst_dir,
    "javaArgs": "-javaagent:unsup.jar -Xmx4G"
}
with open(prof_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)
print("✅ 官方啟動器已新增獨立安裝檔 JustinTse257MTR (" + fabric_ver + ")")
PY
fi

SHORTCUT="$HOME/Desktop/更新JustinTse257MTR.command"
cat << EOF > "$SHORTCUT"
#!/bin/bash
echo "=== JustinTse257MTR 通用 Mod 與資源包更新器 ==="
read -p "請拖入你啟動器嘅遊戲資料夾（直接按 Enter 預設為官方獨立資料夾）: " TARGET
TARGET="\${TARGET:-$INST_DIR}"
TARGET="\${TARGET//\'/}"
mkdir -p "\$TARGET"
cp "$INST_DIR/unsup.jar" "$INST_DIR/unsup.ini" "\$TARGET/"
cd "\$TARGET" && java -jar unsup.jar
echo "✅ 同步完成！可以關閉視窗開 Game。"
EOF
chmod +x "$SHORTCUT"
echo "✅ 全部設定完成！官方啟動器直接揀 JustinTse257MTR；其他啟動器可雙擊桌面「更新JustinTse257MTR.command」。"

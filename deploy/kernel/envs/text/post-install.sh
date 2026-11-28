#!/bin/sh
# NLTK 语料在 GitHub 上，内核运行时连不上，构建时预装到 NLTK 默认搜索路径 /usr/local/share/nltk_data
# nltk 3.10 起下载目录必须在 NLTK_DATA 允许的路径里，否则每个包都被安全检查拒绝（下载器仍以 0 退出），
# 所以显式设 NLTK_DATA，并在最后逐个确认语料确实存在。
# 下载器把 zip 存成 0600，内核以非 root 用户运行读不到，所以统一放开读权限。
set -e
D=/usr/local/share/nltk_data
mkdir -p "$D"
NLTK_DATA="$D" python -m nltk.downloader -q -d "$D" \
  punkt_tab stopwords wordnet omw-1.4 vader_lexicon averaged_perceptron_tagger_eng
chmod -R a+rX "$D"
NLTK_DATA="$D" python - <<'PY'
import nltk
for res in ["tokenizers/punkt_tab", "corpora/stopwords", "corpora/wordnet", "corpora/omw-1.4",
            "sentiment/vader_lexicon.zip", "taggers/averaged_perceptron_tagger_eng"]:
    nltk.data.find(res)
print("nltk 语料齐全")
PY

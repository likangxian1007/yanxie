"""文本与社会网络环境自检：中文分词、情感、主题模型、词向量、英文 NLTK 语料、网络社区发现、中文词云。"""

import os
import sys

sys.path.insert(0, os.environ.get("SRH_SELFTEST_LIB", "/opt/srh/selftest"))
from srh_selftest import SelfTest  # noqa: E402

DOCS = [
    "研究团队在实验室讨论数据分析方法",
    "学生用问卷调查收集社会网络数据",
    "数据分析需要清洗和可视化",
    "社会网络分析关注节点之间的关系",
    "实验室的同学一起写论文和做实验",
    "问卷数据的信度和效度需要检验",
]

t = SelfTest("text")
t.imports(
    [
        "jieba",
        "snownlp",
        "gensim",
        "nltk",
        "networkx",
        "igraph",
        "wordcloud",
        "sklearn=scikit-learn",
        "pandas",
        "matplotlib",
    ]
)
t.kernel("python3", "import jieba; print('/'.join(jieba.lcut('社会网络分析')))", "社会")


@t.check("jieba 中文分词与关键词提取")
def _():
    import jieba
    import jieba.analyse

    words = jieba.lcut("研协是一个多人协作的科研平台")
    tags = jieba.analyse.extract_tags("。".join(DOCS), topK=3)
    assert "科研" in words or "平台" in words
    return f"{'/'.join(words)}；关键词 {tags}"


@t.check("SnowNLP 中文情感倾向")
def _():
    from snownlp import SnowNLP

    good, bad = SnowNLP("这个结果非常好，大家都很满意").sentiments, SnowNLP("太糟糕了，完全失败").sentiments
    assert good > bad
    return f"正面 {good:.2f} / 负面 {bad:.2f}"


@t.check("gensim LDA 主题模型与 Word2Vec")
def _():
    import jieba
    from gensim import corpora
    from gensim.models import LdaModel, Word2Vec

    texts = [[w for w in jieba.lcut(d) if len(w) > 1] for d in DOCS]
    dic = corpora.Dictionary(texts)
    lda = LdaModel([dic.doc2bow(x) for x in texts], num_topics=2, id2word=dic, random_state=1, passes=5)
    w2v = Word2Vec(texts * 20, vector_size=16, min_count=1, seed=1, workers=1)
    return f"主题 1：{lda.print_topic(0, 3)}；词向量 {len(w2v.wv)} 个词"


@t.check("NLTK 英文分词、停用词、VADER 情感（语料已预装）")
def _():
    import nltk
    from nltk.corpus import stopwords, wordnet
    from nltk.sentiment import SentimentIntensityAnalyzer

    tokens = nltk.word_tokenize("The survey results were surprisingly good.")
    sw = len(stopwords.words("english"))
    syn = len(wordnet.synsets("network"))
    score = SentimentIntensityAnalyzer().polarity_scores("This is a great result")["compound"]
    assert tokens and sw > 100 and syn > 0 and score > 0
    return f"{len(tokens)} 个词，停用词 {sw} 个，VADER {score:.2f}"


@t.check("社区发现：networkx Louvain 与 igraph Leiden")
def _():
    import igraph as ig
    import networkx as nx

    g = nx.karate_club_graph()
    comms = nx.community.louvain_communities(g, seed=1)
    q = nx.community.modularity(g, comms)
    # igraph 的 Leiden 没有 seed 参数（用全局随机数），固定 random 的种子保证结果可复现
    import random

    random.seed(1)
    ig.set_random_number_generator(random)
    leiden = ig.Graph.Famous("Zachary").community_leiden(objective_function="modularity", n_iterations=-1)
    return f"Louvain {len(comms)} 个社区，Q = {q:.3f}；Leiden {len(leiden)} 个社区"


@t.check("TF-IDF + jieba 分词（scikit-learn）")
def _():
    import jieba
    from sklearn.feature_extraction.text import TfidfVectorizer

    m = TfidfVectorizer(tokenizer=jieba.lcut, token_pattern=None).fit_transform(DOCS)
    return f"{m.shape[0]} 篇 × {m.shape[1]} 个词"


def draw(ax):
    from collections import Counter

    import jieba
    from wordcloud import WordCloud

    freq = Counter(w for d in DOCS for w in jieba.lcut(d) if len(w) > 1)
    # 字体来自镜像的 FONT_PATH 环境变量（文泉驿微米黑），不传 font_path 也能显示中文
    wc = WordCloud(width=480, height=260, background_color="white", random_state=1).generate_from_frequencies(freq)
    ax.imshow(wc, interpolation="bilinear")
    ax.axis("off")


t.plot("文本环境自检：中文词云", draw)
t.finish()

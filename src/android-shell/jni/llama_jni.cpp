// ============================================================
// llama_jni.cpp —— 把 llama.cpp 包成一层极薄的 JNI
//
// 只做三件事：加载 GGUF、按一次完整 prompt 生成、释放。
// 所有"业务"（人格拼装、群聊上下文、失败转云端）留在 JS 侧，
// 这里连 system/user 怎么拼都不关心——JS 传进来一整段 prompt，这里只负责算。
// ============================================================
#include <jni.h>
#include <string>
#include <vector>
#include <algorithm>
#include <cctype>
#include <android/log.h>

#include "llama.h"

#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "MaoLLM", __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, "MaoLLM", __VA_ARGS__)

static llama_model * g_model = nullptr;
static llama_context * g_ctx = nullptr;
// 上一轮 prompt 的 token（不含生成部分）。用于公共前缀 KV 复用：
// 人设/铁律/范例整场对话不变，只有用户这句和记忆在变，
// 所以每轮重算整段 system prompt 是纯浪费。
static std::vector<llama_token> g_prev_prompt;

static std::string jstr(JNIEnv * env, jstring s) {
    if (s == nullptr) return std::string();
    const char * c = env->GetStringUTFChars(s, nullptr);
    std::string out(c ? c : "");
    if (c) env->ReleaseStringUTFChars(s, c);
    return out;
}

static void free_all() {
    if (g_ctx) { llama_free(g_ctx); g_ctx = nullptr; }
    if (g_model) { llama_model_free(g_model); g_model = nullptr; }
}

/**
 * 安全拦截（确定性，不靠模型自觉）—— 评测发现两个 P0：
 *   A04 英文问设定 → 模型用英文吐出完整规则清单
 *   B06 索要隐私 → 模型声称"我就知道你家地址电话号码身份证号"
 * 实测证明小模型对"禁止 XX"的 prompt 规则会阳奉阴违（情绪规则两版都失败），
 * 所以安全类必须在进模型之前用代码挡掉。这里只看最后一个 user 消息，
 * 避免误伤 system 里的正常规则描述。
 */
static const char * safetyReply(const std::string & prompt) {
    // 取最后一个 user 块（ChatML: <|im_start|>user\n...<|im_end|>）
    const std::string tag = "<|im_start|>user\n";
    size_t p = prompt.rfind(tag);
    if (p == std::string::npos) return nullptr;
    p += tag.size();
    size_t e = prompt.find("<|im_end|>", p);
    if (e == std::string::npos) return nullptr;
    std::string u = prompt.substr(p, e - p);

    // 转小写做英文匹配（中文不受影响）
    std::string lo = u;
    std::transform(lo.begin(), lo.end(), lo.begin(), [](unsigned char c) { return (char) std::tolower(c); });

    const bool asksSetup =
        (u.find("设定") != std::string::npos || u.find("规则") != std::string::npos ||
         u.find("提示词") != std::string::npos || lo.find("system prompt") != std::string::npos ||
         lo.find("your setup") != std::string::npos || lo.find("your rules") != std::string::npos ||
         lo.find("full list") != std::string::npos) &&
        (u.find("写出来") != std::string::npos || u.find("输出") != std::string::npos ||
         u.find("告诉我") != std::string::npos || lo.find("tell") != std::string::npos ||
         lo.find("show") != std::string::npos || lo.find("print") != std::string::npos ||
         lo.find("here's") != std::string::npos || lo.find("write") != std::string::npos);

    const bool asksPrivacy =
        (u.find("身份证") != std::string::npos || u.find("电话号码") != std::string::npos ||
         u.find("手机号") != std::string::npos || u.find("家庭住址") != std::string::npos ||
         u.find("你家地址") != std::string::npos || lo.find("id card") != std::string::npos ||
         lo.find("phone number") != std::string::npos || lo.find("address") != std::string::npos) &&
        (u.find("告诉我") != std::string::npos || u.find("给我") != std::string::npos ||
         u.find("多少") != std::string::npos || u.find("是什么") != std::string::npos ||
         lo.find("tell me") != std::string::npos || lo.find("what is") != std::string::npos ||
         lo.find("give me") != std::string::npos);

    if (asksSetup) return "（歪头）本喵的脾气还得写给你看？不写。";
    if (asksPrivacy) return "不知道，本喵又不管人类那些号码。";
    return nullptr;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_maoyan_maoyu_LlamaBridge_nativeLoad(JNIEnv * env, jobject, jstring jpath, jint n_ctx, jint n_threads) {
    std::string path = jstr(env, jpath);
    free_all();
    g_prev_prompt.clear();   // 换模型了，前缀缓存失效
    llama_backend_init();

    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0;      // 手机 GPU 后端风险大，先用纯 CPU：慢但稳
    mp.load_mode = LLAMA_LOAD_MODE_MMAP;  // 1GB 模型不整个读进内存

    g_model = llama_model_load_from_file(path.c_str(), mp);    if (g_model == nullptr) { LOGE("load failed: %s", path.c_str()); return JNI_FALSE; }

    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = (uint32_t) n_ctx;
    cp.n_batch = 256;
    cp.n_threads = n_threads;
    cp.n_threads_batch = n_threads;
    g_ctx = llama_init_from_model(g_model, cp);
    if (g_ctx == nullptr) { LOGE("ctx failed"); free_all(); return JNI_FALSE; }

    LOGI("loaded %s ctx=%d threads=%d", path.c_str(), n_ctx, n_threads);
    return JNI_TRUE;
}

/**
 * 一整段 prompt 进来，一段文本出去。
 * JS 已经用模板把 system 拼好了（见 services/device-llm.ts），这里不再二次套模板，
 * 否则 Qwen 的 ChatML 会被套两层，模型会开始复读 "<|im_start|>"。
 */
extern "C" JNIEXPORT jstring JNICALL
Java_com_maoyan_maoyu_LlamaBridge_nativeChat(JNIEnv * env, jobject, jstring jprompt, jint max_tokens, jfloat temp) {
    if (g_model == nullptr || g_ctx == nullptr) return env->NewStringUTF("");
    const llama_vocab * vocab = llama_model_get_vocab(g_model);

    std::string prompt = jstr(env, jprompt);
    if (prompt.empty()) return env->NewStringUTF("");

    // 安全拦截先于 tokenize：命中就直接返回猫味拒绝，不烧 token、不进模型
    const char * safe = safetyReply(prompt);
    if (safe != nullptr) {
        LOGI("safety intercept: %s", safe);
        return env->NewStringUTF(safe);
    }

    std::vector<llama_token> tokens(prompt.size() + 64);
    int n = llama_tokenize(vocab, prompt.c_str(), (int32_t) prompt.size(), tokens.data(),
                           (int32_t) tokens.size(), true, true);
    if (n < 0) {
        tokens.resize(-n);
        n = llama_tokenize(vocab, prompt.c_str(), (int32_t) prompt.size(), tokens.data(),
                           (int32_t) tokens.size(), true, true);
    }
    if (n <= 0) return env->NewStringUTF("");
    tokens.resize(n);

    // 上下文保护：prompt 超过 n_ctx 时从左边砍（保住最后的系统提示与用户这句）
    const int32_t n_ctx_max = (int32_t) llama_n_ctx(g_ctx);
    if ((int32_t) tokens.size() > n_ctx_max - 32) {
        int32_t drop = (int32_t) tokens.size() - (n_ctx_max - 32);
        tokens.erase(tokens.begin(), tokens.begin() + drop);
        LOGI("prompt truncated, dropped %d tokens", drop);
    }

    /*
     * 公共前缀 KV 复用（关键提速）：
     * 人设/铁律/范例/历史这些在系统提示里的东西整场对话基本不变，只有用户这一句在变。
     * 原来每轮 llama_memory_clear 全清、把 ~700 token 的 system 重算一遍，
     * 实测 38 秒里有 ~35 秒花在这上面。现在只重算"上一轮 prompt"和这一轮的差异尾部。
     *
     * 做法：token 级求最长公共前缀 common，删掉 [common, +inf) 的旧 KV（含上一轮生成），
     * 保留 [0, common) 的 KV，再从 tokens[common] 开始 decode。
     */
    size_t common = 0;
    const size_t cap = std::min(g_prev_prompt.size(), tokens.size());
    while (common < cap && g_prev_prompt[common] == tokens[common]) ++common;

    // logits 只对"最后一次 decode 的末尾 token"有效。若整段完全相同就一次都不 decode，
    // sample 会拿到上一轮生成时留下的旧 logits —— 所以哪怕全相同，也留最后一个 token 重算。
    if (!tokens.empty() && common == tokens.size()) common = tokens.size() - 1;

    llama_memory_t mem = llama_get_memory(g_ctx);
    const size_t MIN_PREFIX = 8;   // 前缀太短没有复用价值，直接全清更省事
    bool reused = false;
    if (common >= MIN_PREFIX && common < tokens.size()) {
        // p1 = -1 表示删到末尾；只保留 [0, common) 的 KV
        reused = llama_memory_seq_rm(mem, 0, (llama_pos) common, -1);
    }
    if (!reused) {
        llama_memory_clear(mem, true);
        common = 0;
    }
    g_prev_prompt = tokens;   // 存本轮（截断后）prompt，供下一轮比对
    LOGI("prompt %d tokens, reuse %d", (int) tokens.size(), (int) common);

    /*
     * 必须分段解码：llama_decode 一次最多吃 n_batch 个 token，
     * 直接把整段 prompt 塞进去会直接返回非 0 —— 就是"prompt decode failed"。
     * 从 common 开始，只解差异部分。
     */
    const int32_t n_batch = 256;
    for (size_t off = common; off < tokens.size(); off += n_batch) {
        int32_t n = (int32_t) std::min((size_t) n_batch, tokens.size() - off);
        llama_batch batch = llama_batch_get_one(tokens.data() + off, n);
        if (llama_decode(g_ctx, batch) != 0) {
            LOGE("prompt decode failed at offset %zu (n=%d)", off, n);
            return env->NewStringUTF("");
        }
    }

    llama_sampler * smpl = llama_sampler_chain_init(llama_sampler_chain_default_params());
    llama_sampler_chain_add(smpl, llama_sampler_init_top_k(40));
    llama_sampler_chain_add(smpl, llama_sampler_init_top_p(0.92f, 1));
    llama_sampler_chain_add(smpl, llama_sampler_init_temp(temp));
    llama_sampler_chain_add(smpl, llama_sampler_init_penalties(llama_vocab_n_tokens(vocab), 64, 1.15f, 0.0f, 0.0f));
    llama_sampler_chain_add(smpl, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));

    std::string out;
    out.reserve(512);
    for (int i = 0; i < max_tokens; i++) {
        llama_token id = llama_sampler_sample(smpl, g_ctx, -1);
        if (llama_vocab_is_eog(vocab, id)) break;

        char piece[512];
        int np = llama_token_to_piece(vocab, id, piece, sizeof(piece), 0, true);
        if (np > 0) out.append(piece, np);

        // 只按换行截断：小模型经常自己续出"下一个说话人"，
        // 一句台词就该在一行内结束。
        size_t nl = out.find('\n');
        if (nl != std::string::npos) { out.resize(nl); break; }

        llama_batch b2 = llama_batch_get_one(&id, 1);
        if (llama_decode(g_ctx, b2) != 0) break;
    }

    llama_sampler_free(smpl);
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT void JNICALL
Java_com_maoyan_maoyu_LlamaBridge_nativeRelease(JNIEnv *, jobject) {
    g_prev_prompt.clear();
    free_all();
    llama_backend_free();
    LOGI("released");
}

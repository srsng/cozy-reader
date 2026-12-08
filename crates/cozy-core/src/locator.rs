use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// W3C Web Annotation 风格文本选择器，用于 CFI 失效后的重锚定。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub struct TextQuote {
    pub exact: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub prefix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub suffix: Option<String>,
}

/// 格式无关位置坐标，落盘与同步的唯一位置货币。
/// 核心对 epub-cfi 只做不透明存储/比较，不解析 CFI 路径、不接触 DOM。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "kebab-case")]
#[ts(export, export_to = "../../../apps/desktop/src/lib/domain/generated/")]
pub enum Locator {
    EpubCfi {
        cfi: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        quote: Option<TextQuote>,
    },
    PdfPage {
        #[ts(type = "number")]
        page: i64,
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        rect: Option<[f64; 4]>,
    },
    TextOffset {
        chapter: String,
        #[ts(type = "number")]
        offset: i64,
        #[serde(skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        quote: Option<TextQuote>,
    },
    ComicPage {
        #[ts(type = "number")]
        page: i64,
    },
    MediaTime {
        chapter: String,
        seconds: f64,
    },
}

impl Locator {
    /// 提取 epub-cfi 的 CFI 字符串（供客户端导航）；非 epub-cfi 返回 None。
    pub fn cfi(&self) -> Option<&str> {
        match self {
            Locator::EpubCfi { cfi, .. } => Some(cfi),
            _ => None,
        }
    }

    pub fn quote(&self) -> Option<&TextQuote> {
        match self {
            Locator::EpubCfi { quote, .. } | Locator::TextOffset { quote, .. } => quote.as_ref(),
            _ => None,
        }
    }
}

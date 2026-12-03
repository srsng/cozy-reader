import Blockquote from './blockquote.svelte';
import Heading from './heading.svelte';
import Image from './image.svelte';
import Link from './link.svelte';
import Text from './text.svelte';
import Strong from './strong.svelte';
import Html from './html.svelte';
import Details from './details.svelte';
import Media from './media.svelte';
import Paragraph from './paragraph.svelte';
import Br from './br.svelte';
import Em from './em.svelte';
import Code from './code.svelte';
import Del from './del.svelte';
import { Separator as Hr } from '$ui/separator';
import ListItem from './list-item.svelte';
import List from './list.svelte';
import Codespan from './codespan.svelte';
import Formula from './formula.svelte';
import Table from './table.svelte';

const renderers = {
    blockquote: Blockquote,
    code: Code,
    codespan: Codespan,
    del: Del,
    heading: Heading,
    image: Image,
    link: Link,
    text: Text,
    strong: Strong,
    html: Html,
    details: Details,
    media: Media,
    paragraph: Paragraph,
    br: Br,
    em: Em,
    hr: Hr,
    list: List,
    list_item: ListItem,
    math: Formula,
    table: Table
};

export {
    Blockquote,
    Heading,
    Image,
    Link,
    Text,
    Strong,
    Html,
    Details,
    Media,
    Paragraph,
    Br,
    Em,
    Hr,
    Code,
    Del,
    Formula,
    Table,
    renderers
};

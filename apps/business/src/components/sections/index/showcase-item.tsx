import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { Anchor } from '@sedaia/ui';

interface ShowcaseItemProps {
    title: string;
    description: string;
    imagePath: string;
    href: string;
    linkLabel: string;
}

export default function ShowcaseItem(props: ShowcaseItemProps) {
    return (
        <div
            class={'showcase__item'}
            style={{
                'background-image': `url(${resolveCdnPath(props.imagePath)})`,
            }}
        >
            <div class={'showcase__item__content'}>
                <h3>{props.title}</h3>
                <p>{props.description}</p>
                <Anchor href={props.href} emboss={true}>
                    {props.linkLabel}
                </Anchor>
            </div>
        </div>
    );
}

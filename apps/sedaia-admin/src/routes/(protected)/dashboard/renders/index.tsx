import { Title } from '@solidjs/meta';

export default function RenderHome() {
    return (
        <main>
            <Title>Render Management</Title>

            <article>
                <div class={'render-list'}>
                    <RenderListItem basePath={''} description={''} />
                </div>
            </article>
        </main>
    );
}

function RenderListItem(render: { basePath: string, description: string }) {
    return (
        <div class={'render-item'} data-expanded={false}>
            <div class={'line-display'}>
                <img
                    src={`${render.basePath}/thumbnail.webp`}
                    alt={render.description}
                />
                <span>Frozen Phoenix</span>
            </div>
            <div class={'expanded-item'}>
                <form>
                    <input type={'text'} value={''} />

                    <input type={'submit'} value={'Submit'} />
                </form>
            </div>
        </div>
    );
}

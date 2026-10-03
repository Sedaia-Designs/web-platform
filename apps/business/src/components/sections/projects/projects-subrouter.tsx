import SubRouter from "~/components/sections/shared/subrouter";

interface ProjectsSubRouterProps {
    onClose: () => void
}

export default function ProjectsSubRouter(props: ProjectsSubRouterProps) {
    return (
        <SubRouter
            onClose={() => props.onClose()}
            baseRoute={"/projects"}
            routes={{
                'Blender Dev': {href: "/blender-development"},
                'Sacr': {href: "/sacr"},
                'Web Platform': {href: "/web-platform"},
            }}>
            Projects
        </SubRouter>
    )
}

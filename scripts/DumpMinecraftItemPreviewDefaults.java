import com.google.gson.GsonBuilder;
import java.util.ArrayList;
import java.util.TreeMap;
import net.minecraft.SharedConstants;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.component.DataComponentInitializers;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.data.registries.VanillaRegistries;
import net.minecraft.server.Bootstrap;

class DumpMinecraftItemPreviewDefaults {
    record PreviewDefaults(Integer damage, Boolean glint) {}

    private static HolderLookup.Provider createVanillaLookup() throws ReflectiveOperationException {
        // Vanilla split world and reloadable registries in 26.3.
        try {
            return (HolderLookup.Provider) VanillaRegistries.class.getMethod("createLookup").invoke(null);
        } catch (NoSuchMethodException oldEntryPointMissing) {
            var world = (HolderLookup.Provider) VanillaRegistries.class.getMethod("createWorldLookup").invoke(null);
            return (HolderLookup.Provider) VanillaRegistries.class
                    .getMethod("createReloadableLookup", HolderLookup.Provider.class).invoke(null, world);
        }
    }

    public static void main(String[] args) throws ReflectiveOperationException {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();

        var lookup = createVanillaLookup();
        BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(lookup)
                .forEach(DataComponentInitializers.PendingComponents::apply);

        var defaults = new TreeMap<String, PreviewDefaults>();
        var failures = new ArrayList<String>();
        BuiltInRegistries.ITEM.entrySet().forEach(entry -> {
            String itemId = entry.getKey().identifier().toString();
            var stack = entry.getValue().getDefaultInstance();
            int maxDamage = stack.getMaxDamage();
            boolean glint;
            try {
                glint = stack.hasFoil();
            } catch (RuntimeException error) {
                failures.add(itemId + ": " + error);
                return;
            }
            if (maxDamage > 0 || glint) {
                defaults.put(itemId, new PreviewDefaults(
                        maxDamage > 0 ? maxDamage : null, glint ? true : null));
            }
        });
        if (!failures.isEmpty()) {
            throw new IllegalStateException("Couldn't read item defaults: " + failures);
        }

        var gson = new GsonBuilder().disableHtmlEscaping().create();
        System.out.println("COMMAND_STUDIO_ITEM_PREVIEW_DEFAULTS:" + gson.toJson(defaults));
    }
}

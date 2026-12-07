import com.google.gson.GsonBuilder;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;
import net.minecraft.SharedConstants;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.component.DataComponentInitializers;
import net.minecraft.core.component.TypedDataComponent;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.data.registries.VanillaRegistries;
import net.minecraft.nbt.NbtOps;
import net.minecraft.nbt.Tag;
import net.minecraft.resources.RegistryOps;
import net.minecraft.server.Bootstrap;

class DumpMinecraftRegistries {
    record ComponentRow(boolean persistent, String sample, String sampleItem) {}
    record Sample(String value, String item) {}

    private static HolderLookup.Provider createVanillaLookup() throws ReflectiveOperationException {
        // Vanilla's report bootstrap split world and reloadable registries in 26.3.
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

        var items = new TreeMap<String, String>();
        var attributes = new TreeMap<String, String>();
        var components = new TreeMap<String, ComponentRow>();
        var samples = new HashMap<String, Sample>();
        var lookup = createVanillaLookup();
        BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(lookup)
                .forEach(DataComponentInitializers.PendingComponents::apply);
        RegistryOps<Tag> ops = RegistryOps.create(NbtOps.INSTANCE, lookup);

        BuiltInRegistries.ITEM.entrySet().stream()
                .sorted(Map.Entry.comparingByKey((a, b) -> a.identifier().compareTo(b.identifier())))
                .forEach(entry -> {
                    String itemId = entry.getKey().identifier().toString();
                    var item = entry.getValue();
                    items.put(itemId, item.getDescriptionId());
                    for (TypedDataComponent<?> component : item.getDefaultInstance().getComponents()) {
                        if (component.type().isTransient()) continue;
                        String id = BuiltInRegistries.DATA_COMPONENT_TYPE.getKey(component.type()).toString();
                        if (samples.containsKey(id)) continue;
                        component.encodeValue(ops).result()
                                .ifPresent(value -> samples.put(id, new Sample(value.toString(), itemId)));
                    }
                });

        BuiltInRegistries.ATTRIBUTE.entrySet().forEach(entry ->
                attributes.put(entry.getKey().identifier().toString(), entry.getValue().getDescriptionId()));

        BuiltInRegistries.DATA_COMPONENT_TYPE.entrySet().forEach(entry -> {
            String id = entry.getKey().identifier().toString();
            Sample sample = samples.get(id);
            components.put(id, new ComponentRow(!entry.getValue().isTransient(),
                    sample == null ? null : sample.value(), sample == null ? null : sample.item()));
        });

        var dump = new LinkedHashMap<String, Object>();
        dump.put("items", items);
        dump.put("attributes", attributes);
        dump.put("components", components);
        var gson = new GsonBuilder().disableHtmlEscaping().create();
        System.out.println("COMMAND_STUDIO_REGISTRIES:" + gson.toJson(dump));
    }
}
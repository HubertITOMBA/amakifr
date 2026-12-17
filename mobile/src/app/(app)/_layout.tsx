import { Tabs } from "expo-router";
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ColorValue,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AmakiStackHeader } from "@/components/layout/amaki-stack-header";
import { TabBarIcon } from "@/components/tab-bar-icon";
import { formatTabUnreadBadge } from "@/api/notifications-state";
import { AmakiColors } from "@/constants/theme";
import {
  TAB_BAR_HOME_DISC,
  TAB_BAR_ICON_SLOT,
  TAB_BAR_LABEL_FONT_SIZE,
  TAB_BAR_MIN_BOTTOM_INSET,
  TAB_BAR_MIN_TOUCH_DP,
  TAB_BAR_PAD_TOP,
  tabBarTotalHeight,
} from "@/features/layout/tab-bar-layout";
import { UnreadCountProvider, useUnreadCount } from "@/hooks/unread-count";
import { PushNotificationsBootstrap } from "@/hooks/push-notifications-bootstrap";

/**
 * Libellé d’onglet — jusqu’à 2 lignes, scaling système conservé (A54-03).
 */
function TabBarLabelText({
  color,
  children,
}: {
  color: ColorValue;
  children: string;
}) {
  return (
    <Text
      style={[styles.tabLabel, { color }]}
      numberOfLines={2}
      allowFontScaling
    >
      {children}
    </Text>
  );
}

function AppTabs() {
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { unreadCount, refreshUnreadCount } = useUnreadCount();
  const bottomPad = Math.max(insets.bottom, TAB_BAR_MIN_BOTTOM_INSET);
  const barHeight = tabBarTotalHeight(fontScale, insets.bottom);
  const badge = formatTabUnreadBadge(unreadCount);

  return (
    <Tabs
      screenOptions={{
        header: (props) => <AmakiStackHeader {...props} />,
        headerTintColor: AmakiColors.surface,
        headerTitleStyle: { fontWeight: "600" },
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: AmakiColors.background },
        tabBarActiveTintColor: AmakiColors.primary,
        tabBarInactiveTintColor: AmakiColors.textMuted,
        tabBarAllowFontScaling: true,
        tabBarStyle: {
          backgroundColor: AmakiColors.surface,
          borderTopColor: AmakiColors.border,
          height: barHeight,
          paddingBottom: bottomPad,
          paddingTop: TAB_BAR_PAD_TOP,
        },
        tabBarItemStyle: {
          minHeight: TAB_BAR_MIN_TOUCH_DP,
          paddingVertical: 2,
        },
        tabBarIconStyle: {
          width: TAB_BAR_ICON_SLOT,
          height: TAB_BAR_ICON_SLOT,
        },
        tabBarLabelStyle: {
          fontSize: TAB_BAR_LABEL_FONT_SIZE,
          fontWeight: "600",
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Accueil",
          headerShown: false,
          tabBarLabel: ({ color }) => (
            <TabBarLabelText color={color}>Accueil</TabBarLabelText>
          ),
          tabBarIcon: ({ focused }) => (
            <View style={styles.iconSlot}>
              <View
                style={[
                  styles.homeDisc,
                  focused ? styles.homeIconActive : styles.homeIconIdle,
                ]}
              >
                <TabBarIcon
                  name="home"
                  fontScale={fontScale}
                  color={focused ? AmakiColors.surface : AmakiColors.primary}
                />
              </View>
            </View>
          ),
          tabBarButton: (props) => (
            <Pressable
              accessibilityRole={props.accessibilityRole}
              accessibilityState={props.accessibilityState}
              accessibilityLabel={props.accessibilityLabel}
              testID={props.testID}
              onPress={props.onPress}
              onLongPress={props.onLongPress}
              style={styles.homeTabButton}
            >
              {props.children}
            </Pressable>
          ),
        }}
        listeners={{
          focus: () => {
            void refreshUnreadCount();
          },
        }}
      />
      <Tabs.Screen
        name="cotisations"
        options={{
          title: "Mes cotisations",
          tabBarLabel: ({ color }) => (
            <TabBarLabelText color={color}>Cotisations</TabBarLabelText>
          ),
          tabBarIcon: ({ color }) => (
            <View style={styles.iconSlot}>
              <TabBarIcon
                name="cotisations"
                color={color}
                fontScale={fontScale}
              />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Notifications",
          tabBarBadge: badge,
          tabBarBadgeStyle: {
            backgroundColor: AmakiColors.danger,
            color: AmakiColors.surface,
            fontSize: 10,
          },
          tabBarLabel: ({ color }) => (
            <TabBarLabelText color={color}>Notifications</TabBarLabelText>
          ),
          tabBarIcon: ({ color }) => (
            <View style={styles.iconSlot}>
              <TabBarIcon
                name="notifications"
                color={color}
                fontScale={fontScale}
              />
            </View>
          ),
        }}
        listeners={{
          focus: () => {
            void refreshUnreadCount();
          },
        }}
      />
      <Tabs.Screen
        name="profil"
        options={{
          title: "Profil",
          headerShown: false,
          tabBarLabel: ({ color }) => (
            <TabBarLabelText color={color}>Profil</TabBarLabelText>
          ),
          tabBarIcon: ({ color }) => (
            <View style={styles.iconSlot}>
              <TabBarIcon name="profil" color={color} fontScale={fontScale} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="cotisations-historique"
        options={{
          title: "Historique des paiements",
          href: null,
        }}
      />
      <Tabs.Screen
        name="documents"
        options={{
          title: "Documents",
          href: null,
        }}
      />
      <Tabs.Screen
        name="passeport"
        options={{
          title: "Mon passeport",
          href: null,
        }}
      />
      <Tabs.Screen
        name="taches"
        options={{
          title: "Mes tâches",
          href: null,
        }}
      />
      <Tabs.Screen
        name="reunions"
        options={{
          title: "Les réunions",
          href: null,
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="reunions-host"
        options={{
          title: "Accueillir une réunion",
          href: null,
        }}
      />
      <Tabs.Screen
        name="evenements"
        options={{
          title: "Événements",
          href: null,
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="sondages"
        options={{
          title: "Mes sondages",
          href: null,
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="elections"
        options={{
          title: "Élections",
          href: null,
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: "Messages",
          href: null,
          headerShown: false,
        }}
      />
    </Tabs>
  );
}

/**
 * Zone authentifiée — bottom tabs Accueil / Cotisations / Notifications / Profil.
 */
export default function AppLayout() {
  return (
    <UnreadCountProvider>
      <PushNotificationsBootstrap>
        <AppTabs />
      </PushNotificationsBootstrap>
    </UnreadCountProvider>
  );
}

const styles = StyleSheet.create({
  homeTabButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: TAB_BAR_MIN_TOUCH_DP,
  },
  /** Slot identique pour les 4 onglets — aligne pictogrammes et libellés. */
  iconSlot: {
    width: TAB_BAR_ICON_SLOT,
    height: TAB_BAR_ICON_SLOT,
    alignItems: "center",
    justifyContent: "center",
  },
  homeDisc: {
    width: TAB_BAR_HOME_DISC,
    height: TAB_BAR_HOME_DISC,
    borderRadius: TAB_BAR_HOME_DISC / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  homeIconActive: {
    backgroundColor: AmakiColors.primary,
    shadowColor: "#0f172a",
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  homeIconIdle: {
    backgroundColor: AmakiColors.primarySoft,
    borderWidth: 1,
    borderColor: AmakiColors.primaryBorder,
  },
  tabLabel: {
    fontSize: TAB_BAR_LABEL_FONT_SIZE,
    fontWeight: "600",
    textAlign: "center",
  },
});
